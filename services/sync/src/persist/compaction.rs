use super::store::{PostgresStore, StoreError, UpdateRow};
use crate::board::schema;
use uuid::Uuid;
use yrs::{Doc, ReadTxn, StateVector, Transact, Update, updates::decoder::Decode};

impl PostgresStore {
    pub(super) async fn compact_board(&self, board: Uuid) -> Result<(), StoreError> {
        let mut tx = self.pool.begin().await?;
        let locked: bool =
            sqlx::query_scalar("SELECT pg_try_advisory_xact_lock(hashtextextended($1::text,0))")
                .bind(board.to_string())
                .fetch_one(&mut *tx)
                .await?;
        if !locked {
            return Ok(());
        }
        let (count,bytes): (i64,i64) = sqlx::query_as("SELECT count(*),coalesce(sum(octet_length(data)),0)::bigint FROM board_updates WHERE board_id=$1").bind(board).fetch_one(&mut *tx).await?;
        if count <= 500 && bytes <= 1024 * 1024 {
            return Ok(());
        }
        let snapshot: Option<(i64, Vec<u8>)> =
            sqlx::query_as("SELECT upto_seq,state FROM board_snapshots WHERE board_id=$1")
                .bind(board)
                .fetch_optional(&mut *tx)
                .await?;
        let updates: Vec<UpdateRow> = sqlx::query_as(
            "SELECT seq,data,instance_id FROM board_updates WHERE board_id=$1 ORDER BY seq",
        )
        .bind(board)
        .fetch_all(&mut *tx)
        .await?;
        let (upto, state, objects) =
            compact_state(snapshot, &updates).map_err(StoreError::Other)?;
        sqlx::query("INSERT INTO board_snapshots(board_id,upto_seq,state,object_count) VALUES($1,$2,$3,$4) ON CONFLICT(board_id) DO UPDATE SET upto_seq=excluded.upto_seq,state=excluded.state,object_count=excluded.object_count,updated_at=now()").bind(board).bind(upto).bind(state).bind(objects).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM board_updates WHERE board_id=$1 AND seq<=$2")
            .bind(board)
            .bind(upto)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        self.metrics.compactions.inc();
        Ok(())
    }
}
fn compact_state(
    snapshot: Option<(i64, Vec<u8>)>,
    updates: &[UpdateRow],
) -> anyhow::Result<(i64, Vec<u8>, i32)> {
    let doc = Doc::new();
    let mut upto = 0;
    {
        let mut txn = doc.transact_mut();
        if let Some((seq, state)) = snapshot {
            txn.apply_update(Update::decode_v1(&zstd::decode_all(state.as_slice())?)?)?;
            upto = seq;
        }
        for row in updates {
            txn.apply_update(Update::decode_v1(&row.data)?)?;
            upto = upto.max(row.seq);
        }
    }
    let state = doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default());
    Ok((
        upto,
        zstd::encode_all(state.as_slice(), 3)?,
        schema::object_count(&doc)?,
    ))
}
