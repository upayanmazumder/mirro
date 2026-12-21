use crate::{r#gen::errors, metrics::Metrics};
use async_trait::async_trait;
use sqlx::{PgPool, postgres::PgPoolOptions};
use std::sync::Arc;
use uuid::Uuid;

#[derive(Debug, thiserror::Error)]
pub(crate) enum StoreError {
    #[error("board_not_found")]
    NotFound,
    #[error("object_not_found")]
    ObjectNotFound,
    #[error("validation_error")]
    Validation,
    #[error("validation_error: locked")]
    Locked,
    #[error("board_full")]
    BoardFull,
    #[error("version_not_found")]
    VersionNotFound,
    #[error("version_restore_conflict")]
    VersionConflict,
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}
impl From<sqlx::Error> for StoreError {
    fn from(value: sqlx::Error) -> Self {
        Self::Other(value.into())
    }
}
impl StoreError {
    pub(crate) fn catalog(&self) -> errors::ErrorInfo {
        match self {
            Self::NotFound => errors::BOARD_NOT_FOUND,
            Self::ObjectNotFound => errors::OBJECT_NOT_FOUND,
            Self::Validation | Self::Locked => errors::VALIDATION_ERROR,
            Self::BoardFull => errors::BOARD_FULL,
            Self::VersionNotFound => errors::VERSION_NOT_FOUND,
            Self::VersionConflict => errors::VERSION_RESTORE_CONFLICT,
            Self::Other(_) => errors::INTERNAL_ERROR,
        }
    }
}
#[derive(sqlx::FromRow)]
pub(crate) struct UpdateRow {
    pub seq: i64,
    pub data: Vec<u8>,
    pub instance_id: String,
}
pub(crate) struct Loaded {
    pub snapshot: Option<Vec<u8>>,
    pub upto: i64,
    pub updates: Vec<UpdateRow>,
}
pub(crate) struct Version<'a> {
    pub name: &'a str,
    pub kind: &'a str,
    pub user: Option<Uuid>,
    pub state: &'a [u8],
    pub objects: i32,
}
#[async_trait]
pub(crate) trait BoardStore: Send + Sync {
    async fn load(&self, board: Uuid, after: i64) -> Result<Loaded, StoreError>;
    async fn append(&self, board: Uuid, data: &[u8], instance: &str) -> Result<(), StoreError>;
    async fn compact(&self, board: Uuid) -> Result<(), StoreError>;
    async fn save_version(&self, board: Uuid, version: Version<'_>) -> Result<Uuid, StoreError>;
    async fn load_version(&self, board: Uuid, version: Uuid) -> Result<Vec<u8>, StoreError>;
    async fn ready(&self) -> bool;
}
pub(crate) struct PostgresStore {
    pub(super) pool: PgPool,
    pub(super) metrics: Arc<Metrics>,
}
impl PostgresStore {
    pub(crate) async fn connect(url: &str, metrics: Arc<Metrics>) -> anyhow::Result<Self> {
        let pool = PgPoolOptions::new()
            .max_connections(10)
            .after_connect(|conn, _| {
                Box::pin(async move {
                    sqlx::query("SET statement_timeout=5000")
                        .execute(conn)
                        .await?;
                    Ok(())
                })
            })
            .connect(url)
            .await?;
        Ok(Self { pool, metrics })
    }
}
#[async_trait]
impl BoardStore for PostgresStore {
    async fn load(&self, board: Uuid, after: i64) -> Result<Loaded, StoreError> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            .execute(&mut *tx)
            .await?;
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM boards WHERE id=$1 AND deleted_at IS NULL)",
        )
        .bind(board)
        .fetch_one(&mut *tx)
        .await?;
        if !exists {
            return Err(StoreError::NotFound);
        }
        let snapshot: Option<(i64, Vec<u8>)> = sqlx::query_as(
            "SELECT upto_seq,state FROM board_snapshots WHERE board_id=$1 AND upto_seq > $2",
        )
        .bind(board)
        .bind(after)
        .fetch_optional(&mut *tx)
        .await?;
        let (upto, snapshot) = match snapshot {
            Some((seq, state)) => (seq, Some(state)),
            None => (after, None),
        };
        let updates = sqlx::query_as("SELECT seq,data,instance_id FROM board_updates WHERE board_id=$1 AND seq>$2 ORDER BY seq").bind(board).bind(upto).fetch_all(&mut *tx).await?;
        tx.commit().await?;
        Ok(Loaded {
            snapshot,
            upto,
            updates,
        })
    }
    async fn append(&self, board: Uuid, data: &[u8], instance: &str) -> Result<(), StoreError> {
        let mut tx = self.pool.begin().await?;
        // Serialize sequence allocation and commit per board to make catch-up watermarks safe.
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))")
            .bind(board.to_string())
            .execute(&mut *tx)
            .await?;
        sqlx::query("INSERT INTO board_updates(board_id,data,instance_id) VALUES($1,$2,$3)")
            .bind(board)
            .bind(data)
            .bind(instance)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
    async fn compact(&self, board: Uuid) -> Result<(), StoreError> {
        self.compact_board(board).await
    }
    async fn save_version(&self, board: Uuid, version: Version<'_>) -> Result<Uuid, StoreError> {
        self.insert_version(board, version).await
    }
    async fn load_version(&self, board: Uuid, version: Uuid) -> Result<Vec<u8>, StoreError> {
        self.fetch_version_state(board, version).await
    }
    async fn ready(&self) -> bool {
        sqlx::query("SELECT 1").execute(&self.pool).await.is_ok()
    }
}
