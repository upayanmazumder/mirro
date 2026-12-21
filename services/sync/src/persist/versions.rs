use super::store::{PostgresStore, StoreError, Version};
use uuid::Uuid;

impl PostgresStore {
    pub(super) async fn insert_version(
        &self,
        board: Uuid,
        version: Version<'_>,
    ) -> Result<Uuid, StoreError> {
        let state = zstd::encode_all(version.state, 3).map_err(anyhow::Error::from)?;
        let mut tx = self.pool.begin().await?;
        if version.kind == "auto" {
            sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))")
                .bind(board.to_string())
                .execute(&mut *tx)
                .await?;
        }
        let id: Uuid=sqlx::query_scalar("INSERT INTO board_versions(board_id,name,kind,state,object_count,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id").bind(board).bind(version.name).bind(version.kind).bind(state).bind(version.objects).bind(version.user).fetch_one(&mut *tx).await?;
        if version.kind == "auto" {
            sqlx::query("DELETE FROM board_versions WHERE board_id=$1 AND kind='auto' AND id NOT IN (SELECT id FROM board_versions WHERE board_id=$1 AND kind='auto' ORDER BY created_at DESC,id DESC LIMIT 50)").bind(board).execute(&mut *tx).await?;
        }
        tx.commit().await?;
        Ok(id)
    }
}
