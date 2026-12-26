use super::{BoardActor, Output};
use crate::{fanout::RemoteMessage, r#gen::errors, ws::protocol};
use serde::Deserialize;
use uuid::Uuid;
use yrs::sync::protocol::Message;

/// Board events that change what an open connection may do. Other event types pass through unchanged.
#[derive(Deserialize)]
#[serde(tag = "type")]
enum BoardEvent {
    #[serde(rename = "membership.changed")]
    MembershipChanged {
        user_id: String,
        caps: Option<Vec<String>>,
    },
    #[serde(other)]
    Other,
}

impl BoardActor {
    pub(super) async fn remote(&mut self, message: RemoteMessage) -> anyhow::Result<()> {
        match message {
            RemoteMessage::Doc(data) => {
                self.apply(&data, "remote")?;
                self.metrics.updates.with_label_values(&["remote"]).inc();
                self.broadcast(&protocol::update(&data).into());
            }
            RemoteMessage::Awareness(bytes) => {
                for message in protocol::decode(&bytes)? {
                    if let Message::Awareness(update) = message {
                        self.awareness.apply_update_with(update, "remote")?;
                    }
                }
                self.broadcast(&bytes.into());
            }
            RemoteMessage::Event(payload) => {
                self.broadcast(&protocol::event(&payload).into());
                if let Ok(BoardEvent::MembershipChanged { user_id, caps }) =
                    serde_json::from_slice(&payload)
                {
                    self.apply_membership(&user_id, caps.as_deref());
                }
            }
            RemoteMessage::Reconnected => self.catchup().await?,
        }
        Ok(())
    }
}
impl BoardActor {
    /// Applies a member's new capabilities to their open connections, so a role change or
    /// removal takes effect without waiting for the next ticket.
    /// A member who can no longer read is closed with a final code, because a new ticket cannot help.
    fn apply_membership(&mut self, user: &str, caps: Option<&[String]>) {
        let readable = caps.is_some_and(|caps| caps.iter().any(|cap| cap == "board.read"));
        let ids: Vec<Uuid> = self
            .connections
            .iter()
            .filter(|(_, c)| c.claims.sub.eq_ignore_ascii_case(user))
            .map(|(id, _)| *id)
            .collect();
        for id in ids {
            match caps {
                Some(caps) if readable => {
                    if let Some(connection) = self.connections.get_mut(&id) {
                        connection.claims.caps = caps.to_vec();
                    }
                }
                _ => {
                    let error = errors::BOARD_NOT_FOUND;
                    self.send(
                        id,
                        Output::Close(error.ws_close.unwrap_or(4404), error.code),
                    );
                    self.leave(id);
                }
            }
        }
    }
}
