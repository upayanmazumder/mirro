use super::{BoardActor, Output};
use crate::{
    board::guard,
    r#gen::errors::{self, ErrorInfo},
    ws::protocol,
};
use uuid::Uuid;

impl BoardActor {
    /// Applies a client write and returns the update to persist and echo.
    /// Objects that break a board limit are removed in the same step, so no reader sees them.
    /// The sender gets an error, and a connection that keeps sending them is closed.
    pub(super) fn apply_write(&mut self, id: Uuid, data: Vec<u8>) -> anyhow::Result<Vec<u8>> {
        self.guard.start();
        let applied = self.apply(&data, &format!("ws:{id}"));
        let touched = self.guard.finish();
        applied?;
        let Some(rejection) = guard::inspect(self.awareness.doc(), &touched) else {
            return Ok(data);
        };
        tracing::warn!(
            board = %self.id,
            connection = %id,
            removed = ?rejection.remove,
            trimmed = ?rejection.trim,
            error = rejection.error.code,
            "client write broke a board limit"
        );
        self.metrics.rejected_objects.inc_by(
            u64::try_from(rejection.remove.len() + rejection.trim.len()).unwrap_or(u64::MAX),
        );
        let removal = guard::repair(self.awareness.doc(), &rejection, "ws-rejected");
        self.report_rejection(id, rejection.error);
        Ok(yrs::merge_updates_v1([
            data.as_slice(),
            removal.as_slice(),
        ])?)
    }

    fn report_rejection(&mut self, id: Uuid, error: ErrorInfo) {
        let Some(connection) = self.connections.get_mut(&id) else {
            return;
        };
        let close = connection.limits.rejected_write();
        self.send(id, Output::Binary(protocol::error(error).into()));
        if close {
            let error = errors::VALIDATION_ERROR;
            self.send(
                id,
                Output::Close(error.ws_close.unwrap_or(1008), error.code),
            );
        }
    }
}
