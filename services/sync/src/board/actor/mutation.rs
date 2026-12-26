use super::BoardActor;
use crate::{
    board::{
        changeset::{ApplyResult, Changeset, RevertResult},
        ids::now_ms,
        mutate, restore, revert,
    },
    r#gen::sync,
    persist::store::StoreError,
};
use uuid::Uuid;
use yrs::{Doc, Transact, Update, updates::decoder::Decode};

impl BoardActor {
    pub(super) async fn apply_mutations(
        &mut self,
        actor: &str,
        origin: &str,
        mutations: &[sync::Mutation],
    ) -> Result<ApplyResult, StoreError> {
        self.catchup().await?;
        let outcome = mutate::apply(self.awareness.doc(), actor, origin, mutations, now_ms())?;
        self.commit(outcome.update).await?;
        Ok(ApplyResult {
            object_ids: outcome.object_ids,
            changeset_json: outcome.changeset_json,
        })
    }

    pub(super) async fn revert_changeset(
        &mut self,
        origin: &str,
        changeset_json: &str,
    ) -> Result<RevertResult, StoreError> {
        self.catchup().await?;
        let changeset: Changeset =
            serde_json::from_str(changeset_json).map_err(|_| StoreError::Validation)?;
        let outcome = revert::apply(self.awareness.doc(), origin, &changeset, now_ms())?;
        self.commit(outcome.update).await?;
        Ok(RevertResult {
            reverted: outcome.reverted,
            skipped_conflicts: outcome.skipped_conflicts,
        })
    }

    pub(super) async fn version_objects(
        &self,
        version: Uuid,
    ) -> Result<Vec<sync::BoardObject>, StoreError> {
        let state = self.store.load_version(self.id, version).await?;
        let doc = Doc::new();
        doc.transact_mut()
            .apply_update(Update::decode_v1(&state).map_err(anyhow::Error::from)?)
            .map_err(anyhow::Error::from)?;
        Ok(super::schema::objects_counted(
            &doc,
            self.id,
            &self.metrics.skipped_objects,
        ))
    }

    pub(super) async fn restore_version(
        &mut self,
        version: Uuid,
        actor: Uuid,
    ) -> Result<Uuid, StoreError> {
        self.catchup().await?;
        self.flush().await?;
        let state = self.store.load_version(self.id, version).await?;
        let pre_restore = self
            .save("Before restore", "pre_restore", Some(actor))
            .await?;
        let outcome = restore::apply(
            self.awareness.doc(),
            self.id,
            &format!("restore:{version}"),
            &state,
        )?;
        self.metrics
            .skipped_objects
            .inc_by(u64::try_from(outcome.skipped).unwrap_or(u64::MAX));
        self.commit(outcome.update).await?;
        Ok(pre_restore)
    }

    async fn commit(&mut self, update: Option<Vec<u8>>) -> Result<(), StoreError> {
        let Some(update) = update else {
            return Ok(());
        };
        self.pending_bytes += update.len();
        self.pending.push(update);
        self.dirty = true;
        self.metrics.updates.with_label_values(&["local"]).inc();
        self.flush().await
    }
}
