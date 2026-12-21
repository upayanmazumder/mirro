use super::BoardActor;
use crate::{fanout::RemoteMessage, ws::protocol};
use yrs::sync::protocol::Message;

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
            }
            RemoteMessage::Reconnected => self.catchup().await?,
        }
        Ok(())
    }
}
