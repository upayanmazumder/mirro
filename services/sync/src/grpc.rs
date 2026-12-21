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
fn status(error: StoreError) -> Status {
    match error {
        StoreError::NotFound => Status::not_found(errors::BOARD_NOT_FOUND.code),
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
        _: Request<sync::ApplyMutationsRequest>,
    ) -> Result<Response<sync::ApplyMutationsResponse>, Status> {
        Err(Status::unimplemented("ApplyMutations is added by I15"))
    }
    async fn revert_changeset(
        &self,
        _: Request<sync::RevertChangesetRequest>,
    ) -> Result<Response<sync::RevertChangesetResponse>, Status> {
        Err(Status::unimplemented("RevertChangeset is added by I15"))
    }
    async fn restore_version(
        &self,
        _: Request<sync::RestoreVersionRequest>,
    ) -> Result<Response<sync::RestoreVersionResponse>, Status> {
        Err(Status::unimplemented("RestoreVersion is added by I23"))
    }
}
