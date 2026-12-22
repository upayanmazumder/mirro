use super::{BoardActor, Output};
use crate::{r#gen::errors, ws::protocol};
use tokio::time::Instant;
use uuid::Uuid;
use yrs::{
    ReadTxn, Transact,
    sync::{
        DefaultProtocol, Protocol,
        protocol::{Message, SyncMessage},
    },
    updates::encoder::Encode,
};

impl BoardActor {
    pub(super) async fn frame(&mut self, id: Uuid, messages: Vec<Message>) -> anyhow::Result<()> {
        ensure_one_request_each(&messages)?;
        if !self.allow_state_request(id, &messages) {
            return Ok(());
        }
        let denied = self.deny_writes(id, &messages);
        for message in messages {
            // A connection dropped mid-frame (for example a full queue) gets no more work.
            if !self.connections.contains_key(&id) {
                return Ok(());
            }
            match message {
                Message::Sync(SyncMessage::SyncStep2(data) | SyncMessage::Update(data)) => {
                    if denied {
                        continue;
                    }
                    self.apply(&data, &format!("ws:{id}"))?;
                    self.pending_bytes += data.len();
                    self.pending.push(data);
                    self.dirty = true;
                    self.metrics.updates.with_label_values(&["local"]).inc();
                    if self.pending_bytes >= 256 * 1024 {
                        self.flush().await?;
                    }
                }
                Message::Awareness(update) => {
                    if let Some(connection) = self.connections.get(&id) {
                        protocol::validate_awareness(&update, &connection.claims.sub)?;
                        for client in update.clients.keys() {
                            anyhow::ensure!(
                                !self
                                    .connections
                                    .iter()
                                    .any(|(other, c)| *other != id && c.clients.contains(client)),
                                "awareness client belongs to another connection"
                            );
                        }
                    }
                    if let Some(connection) = self.connections.get_mut(&id) {
                        connection.clients.extend(update.clients.keys().copied());
                    }
                    let bytes: axum::body::Bytes =
                        Message::Awareness(update.clone()).encode_v1().into();
                    self.awareness.apply_update_with(update, "local")?;
                    self.broadcast(&bytes);
                    self.publish(true, &bytes).await;
                }
                Message::Sync(SyncMessage::SyncStep1(sv)) => {
                    self.flush().await?;
                    let bytes = self
                        .awareness
                        .doc()
                        .transact()
                        .encode_state_as_update_v1(&sv);
                    self.send(
                        id,
                        Output::Binary(
                            Message::Sync(SyncMessage::SyncStep2(bytes))
                                .encode_v1()
                                .into(),
                        ),
                    );
                }
                Message::AwarenessQuery => {
                    if let Some(reply) =
                        DefaultProtocol.handle_awareness_query(&mut self.awareness)?
                    {
                        self.send(id, Output::Binary(reply.encode_v1().into()));
                    }
                }
                Message::Auth(_) | Message::Custom(_, _) => {
                    anyhow::bail!("unexpected client protocol message")
                }
            }
        }
        Ok(())
    }
    /// Answers a viewer's write with `read_only` and closes after repeated tries.
    /// Returns true when the frame's writes must be skipped.
    fn deny_writes(&mut self, id: Uuid, messages: &[Message]) -> bool {
        let Some(connection) = self.connections.get_mut(&id) else {
            return false;
        };
        let denied = !connection.claims.can_edit()
            && messages.iter().any(|m| {
                matches!(
                    m,
                    Message::Sync(SyncMessage::SyncStep2(_) | SyncMessage::Update(_))
                )
            });
        if !denied {
            return false;
        }
        let close = connection.limits.read_only();
        self.send(
            id,
            Output::Binary(protocol::error(errors::READ_ONLY).into()),
        );
        if close {
            self.send(
                id,
                Output::Close(
                    errors::READ_ONLY.ws_close.unwrap_or(4403),
                    errors::READ_ONLY.code,
                ),
            );
        }
        true
    }
    /// Full-state replies encode the whole board, so a connection gets a small budget of them.
    /// Returns false and closes the connection when it is gone or over budget.
    fn allow_state_request(&mut self, id: Uuid, messages: &[Message]) -> bool {
        let Some(connection) = self.connections.get_mut(&id) else {
            return false;
        };
        let asks_state = messages.iter().any(|m| {
            matches!(
                m,
                Message::Sync(SyncMessage::SyncStep1(_)) | Message::AwarenessQuery
            )
        });
        if !asks_state || connection.limits.state_request() {
            return true;
        }
        let error = errors::RATE_LIMITED;
        self.send(id, Output::Binary(protocol::error(error).into()));
        self.send(
            id,
            Output::Close(error.ws_close.unwrap_or(4429), error.code),
        );
        self.leave(id);
        false
    }
    pub(super) fn send(&mut self, id: Uuid, message: Output) {
        if self
            .connections
            .get(&id)
            .is_some_and(|c| c.output.try_send(message).is_err())
        {
            self.leave(id);
        }
    }
    pub(super) fn broadcast(&mut self, bytes: &axum::body::Bytes) {
        let _timer = self.metrics.broadcast.start_timer();
        let slow: Vec<_> = self
            .connections
            .iter()
            .filter_map(|(id, c)| {
                c.output
                    .try_send(Output::Binary(bytes.clone()))
                    .err()
                    .map(|_| *id)
            })
            .collect();
        for id in slow {
            self.leave(id);
        }
    }
    pub(super) fn leave(&mut self, id: Uuid) {
        if let Some(connection) = self.connections.remove(&id) {
            self.metrics.connections.dec();
            self.idle_since = Instant::now();
            let clients: Vec<_> = connection.clients.into_iter().collect();
            for client in &clients {
                self.awareness.remove_state(*client);
            }
            if let Ok(update) = self.awareness.update_with_clients(clients) {
                self.broadcast(&Message::Awareness(update).encode_v1().into());
            }
        }
    }
    pub(super) fn close_all(&mut self, code: u16, reason: &'static str) {
        for (_, connection) in self.connections.drain() {
            let _ = connection.output.try_send(Output::Close(code, reason));
            self.metrics.connections.dec();
        }
    }
}

/// Each state request encodes the whole document, so a frame may carry one of each.
fn ensure_one_request_each(messages: &[Message]) -> anyhow::Result<()> {
    let count = |wanted: fn(&Message) -> bool| messages.iter().filter(|m| wanted(m)).count();
    anyhow::ensure!(
        count(|m| matches!(m, Message::Sync(SyncMessage::SyncStep1(_)))) <= 1
            && count(|m| matches!(m, Message::AwarenessQuery)) <= 1,
        "frame repeats a state request"
    );
    Ok(())
}
