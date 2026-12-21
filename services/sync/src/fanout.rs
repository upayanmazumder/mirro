use async_trait::async_trait;
use tokio::sync::mpsc;
use uuid::Uuid;

mod valkey;
pub(crate) use valkey::ValkeyFanout;

#[derive(Debug)]
pub(crate) enum RemoteMessage {
    Doc(Vec<u8>),
    Awareness(Vec<u8>),
    Event(Vec<u8>),
    Reconnected,
}

pub(crate) struct BoardSubscription {
    receiver: mpsc::Receiver<RemoteMessage>,
}
impl BoardSubscription {
    #[cfg(test)]
    pub(crate) fn pending() -> Self {
        let (_sender, receiver) = mpsc::channel(1);
        Self { receiver }
    }
    pub(crate) fn from_receiver(receiver: mpsc::Receiver<RemoteMessage>) -> Self {
        Self { receiver }
    }
    pub(crate) async fn recv(&mut self) -> Option<RemoteMessage> {
        self.receiver.recv().await
    }
}

pub(crate) struct NotificationSubscription {
    receiver: mpsc::Receiver<RemoteMessage>,
}
impl NotificationSubscription {
    #[cfg(test)]
    pub(crate) fn pending() -> Self {
        let (_sender, receiver) = mpsc::channel(1);
        Self { receiver }
    }
    pub(crate) fn from_receiver(receiver: mpsc::Receiver<RemoteMessage>) -> Self {
        Self { receiver }
    }
    pub(crate) async fn recv(&mut self) -> Option<Vec<u8>> {
        loop {
            if let RemoteMessage::Event(payload) = self.receiver.recv().await? {
                return Some(payload);
            }
        }
    }
}

#[async_trait]
pub(crate) trait Fanout: Send + Sync {
    async fn publish(&self, board: Uuid, awareness: bool, update: &[u8]) -> anyhow::Result<()>;
    async fn subscribe_board(&self, board: Uuid) -> anyhow::Result<BoardSubscription>;
    async fn subscribe_notifications(&self, user: Uuid)
    -> anyhow::Result<NotificationSubscription>;
}

#[cfg(test)]
pub(crate) struct LocalFanout;
#[cfg(test)]
#[async_trait]
impl Fanout for LocalFanout {
    async fn publish(&self, _: Uuid, _: bool, _: &[u8]) -> anyhow::Result<()> {
        Ok(())
    }
    async fn subscribe_board(&self, _: Uuid) -> anyhow::Result<BoardSubscription> {
        Ok(BoardSubscription::pending())
    }
    async fn subscribe_notifications(&self, _: Uuid) -> anyhow::Result<NotificationSubscription> {
        Ok(NotificationSubscription::pending())
    }
}
