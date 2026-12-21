use crate::{
    board::registry::Registry,
    r#gen::{
        errors,
        sync::{self, board_sync_server::BoardSync},
    },
    persist::store::StoreError,
};
use std::sync::Arc;
use tonic::{Request, Response, Status};
use uuid::Uuid;

pub(crate) struct Service {
    pub registry: Arc<Registry>,
}
fn board(value: &str) -> Result<Uuid, Status> {
    Uuid::parse_str(value).map_err(|_| Status::not_found(errors::BOARD_NOT_FOUND.code))
}
fn invalid() -> Status {
    Status::invalid_argument(errors::VALIDATION_ERROR.code)
}
fn status(error: StoreError) -> Status {
    match error {
        StoreError::NotFound => Status::not_found(errors::BOARD_NOT_FOUND.code),
        StoreError::ObjectNotFound => Status::not_found(errors::OBJECT_NOT_FOUND.code),
        StoreError::Validation => invalid(),
        StoreError::Locked => {
            let mut status = invalid();
            status.metadata_mut().insert(
                "mirro-validation-field",
                tonic::metadata::MetadataValue::from_static("locked"),
            );
            status
        }
        StoreError::BoardFull => Status::failed_precondition(errors::BOARD_FULL.code),
        StoreError::VersionNotFound => Status::not_found(errors::VERSION_NOT_FOUND.code),
        StoreError::VersionConflict => {
            Status::failed_precondition(errors::VERSION_RESTORE_CONFLICT.code)
        }
        StoreError::Other(error) => {
            tracing::error!(%error,"BoardSync request failed");
            Status::internal(errors::INTERNAL_ERROR.code)
        }
    }
}
#[tonic::async_trait]
impl BoardSync for Service {
    async fn get_objects(
        &self,
        request: Request<sync::GetObjectsRequest>,
    ) -> Result<Response<sync::GetObjectsResponse>, Status> {
        let handle = self
            .registry
            .get(board(&request.into_inner().board_id)?)
            .await
            .map_err(status)?;
        Ok(Response::new(sync::GetObjectsResponse {
            objects: handle.objects().await.map_err(status)?,
        }))
    }
    async fn get_version_objects(
        &self,
        request: Request<sync::GetVersionObjectsRequest>,
    ) -> Result<Response<sync::GetVersionObjectsResponse>, Status> {
        let input = request.into_inner();
        let version = Uuid::parse_str(&input.version_id).map_err(|_| invalid())?;
        let handle = self
            .registry
            .get(board(&input.board_id)?)
            .await
            .map_err(status)?;
        Ok(Response::new(sync::GetVersionObjectsResponse {
            objects: handle.version_objects(version).await.map_err(status)?,
        }))
    }
    async fn save_version(
        &self,
        request: Request<sync::SaveVersionRequest>,
    ) -> Result<Response<sync::SaveVersionResponse>, Status> {
        let input = request.into_inner();
        let kind = match sync::VersionKind::try_from(input.kind) {
            Ok(sync::VersionKind::Auto) => "auto",
            Ok(sync::VersionKind::Manual) => "manual",
            Ok(sync::VersionKind::PreRestore) => "pre_restore",
            _ => return Err(Status::invalid_argument(errors::VALIDATION_ERROR.code)),
        };
        let user = input
            .created_by
            .as_deref()
            .map(Uuid::parse_str)
            .transpose()
            .map_err(|_| Status::invalid_argument(errors::VALIDATION_ERROR.code))?;
        let handle = self
            .registry
            .get(board(&input.board_id)?)
            .await
            .map_err(status)?;
        let id = handle
            .save(input.name, kind.into(), user)
            .await
            .map_err(status)?;
        Ok(Response::new(sync::SaveVersionResponse {
            version_id: id.to_string(),
        }))
    }
    async fn apply_mutations(
        &self,
        request: Request<sync::ApplyMutationsRequest>,
    ) -> Result<Response<sync::ApplyMutationsResponse>, Status> {
        let input = request.into_inner();
        Uuid::parse_str(&input.actor_user_id).map_err(|_| invalid())?;
        let handle = self
            .registry
            .get(board(&input.board_id)?)
            .await
            .map_err(status)?;
        let result = handle
            .apply(input.actor_user_id, input.origin, input.mutations)
            .await
            .map_err(status)?;
        Ok(Response::new(sync::ApplyMutationsResponse {
            object_ids: result.object_ids,
            changeset_json: result.changeset_json,
        }))
    }
    async fn revert_changeset(
        &self,
        request: Request<sync::RevertChangesetRequest>,
    ) -> Result<Response<sync::RevertChangesetResponse>, Status> {
        let input = request.into_inner();
        let handle = self
            .registry
            .get(board(&input.board_id)?)
            .await
            .map_err(status)?;
        let result = handle
            .revert(input.origin, input.changeset_json)
            .await
            .map_err(status)?;
        Ok(Response::new(sync::RevertChangesetResponse {
            reverted: result.reverted,
            skipped_conflicts: result.skipped_conflicts,
        }))
    }
    async fn restore_version(
        &self,
        request: Request<sync::RestoreVersionRequest>,
    ) -> Result<Response<sync::RestoreVersionResponse>, Status> {
        let input = request.into_inner();
        let version = Uuid::parse_str(&input.version_id).map_err(|_| invalid())?;
        let actor = Uuid::parse_str(&input.actor_user_id).map_err(|_| invalid())?;
        let handle = self
            .registry
            .get(board(&input.board_id)?)
            .await
            .map_err(status)?;
        let pre_restore = handle.restore(version, actor).await.map_err(status)?;
        Ok(Response::new(sync::RestoreVersionResponse {
            pre_restore_version_id: pre_restore.to_string(),
        }))
    }
}
