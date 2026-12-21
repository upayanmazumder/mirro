use super::{BoardSubscription, Fanout, NotificationSubscription, RemoteMessage};
use async_trait::async_trait;
use futures_util::StreamExt;
use redis::aio::{ConnectionManager, ConnectionManagerConfig};
use std::{sync::Arc, time::Duration};
use tokio::sync::{mpsc, oneshot};
use uuid::Uuid;

const INITIAL_BACKOFF: Duration = Duration::from_millis(500);
const MAX_BACKOFF: Duration = Duration::from_secs(15);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(2);
const CHANNEL_CAPACITY: usize = 1024;

#[derive(Clone, Copy)]
enum Channel {
    Doc,
    Awareness,
    Events,
    Notifications,
}

fn board_channel(board: Uuid, kind: &str) -> String {
    format!("mirro:board:{board}:{kind}")
}

fn user_channel(user: Uuid) -> String {
    format!("mirro:user:{user}:notifications")
}

pub(crate) struct ValkeyFanout {
    client: redis::Client,
    connection: ConnectionManager,
    instance_prefix: [u8; 16],
}
impl ValkeyFanout {
    pub(crate) fn connect(url: &str, instance: &str) -> anyhow::Result<Arc<Self>> {
        let client = redis::Client::open(url)?;
        let config = ConnectionManagerConfig::new()
            .set_connection_timeout(Some(CONNECT_TIMEOUT))
            .set_response_timeout(Some(CONNECT_TIMEOUT))
            .set_number_of_retries(0);
        let connection = ConnectionManager::new_lazy_with_config(client.clone(), config)?;
        // Derive a stable instance UUID so restarts keep ignoring their own echoes.
        let instance_prefix = *Uuid::new_v5(&Uuid::NAMESPACE_OID, instance.as_bytes()).as_bytes();
        Ok(Arc::new(Self {
            client,
            connection,
            instance_prefix,
        }))
    }
    async fn subscribe_and_wait(
        &self,
        channels: Vec<(String, Channel)>,
        capacity: usize,
    ) -> mpsc::Receiver<RemoteMessage> {
        let (sender, receiver) = mpsc::channel(capacity.max(1));
        let (ready, subscribed) = oneshot::channel();
        tokio::spawn(run_subscription(
            self.client.clone(),
            channels,
            self.instance_prefix,
            sender,
            Some(ready),
        ));
        let _ = subscribed.await;
        receiver
    }
}

#[async_trait]
impl Fanout for ValkeyFanout {
    async fn publish(&self, board: Uuid, awareness: bool, update: &[u8]) -> anyhow::Result<()> {
        let channel = board_channel(board, if awareness { "awareness" } else { "doc" });
        let mut payload = Vec::with_capacity(self.instance_prefix.len() + update.len());
        payload.extend_from_slice(&self.instance_prefix);
        payload.extend_from_slice(update);
        let mut connection = self.connection.clone();
        let _: i64 = redis::cmd("PUBLISH")
            .arg(channel)
            .arg(payload)
            .query_async(&mut connection)
            .await?;
        Ok(())
    }

    async fn subscribe_board(&self, board: Uuid) -> anyhow::Result<BoardSubscription> {
        let channels = vec![
            (board_channel(board, "doc"), Channel::Doc),
            (board_channel(board, "awareness"), Channel::Awareness),
            (board_channel(board, "events"), Channel::Events),
        ];
        let receiver = self.subscribe_and_wait(channels, CHANNEL_CAPACITY).await;
        Ok(BoardSubscription::from_receiver(receiver))
    }

    async fn subscribe_notifications(
        &self,
        user: Uuid,
    ) -> anyhow::Result<NotificationSubscription> {
        let channels = vec![(user_channel(user), Channel::Notifications)];
        let receiver = self.subscribe_and_wait(channels, 256).await;
        Ok(NotificationSubscription::from_receiver(receiver))
    }
}

async fn run_subscription(
    client: redis::Client,
    channels: Vec<(String, Channel)>,
    instance_prefix: [u8; 16],
    sender: mpsc::Sender<RemoteMessage>,
    mut ready: Option<oneshot::Sender<()>>,
) {
    let mut backoff = INITIAL_BACKOFF;
    let mut connected = false;
    loop {
        if sender.is_closed() {
            return;
        }
        let result = connect_and_forward(
            &client,
            &channels,
            instance_prefix,
            &sender,
            &mut connected,
            &mut ready,
            &mut backoff,
        )
        .await;
        match result {
            Ok(()) => return,
            Err(error) => tracing::warn!(%error, "Valkey subscription failed"),
        }
        if let Some(signal) = ready.take() {
            let _ = signal.send(());
        }
        if sender.is_closed() {
            return;
        }
        tokio::select! {
            () = sender.closed() => return,
            () = tokio::time::sleep(backoff) => {}
        }
        backoff = (backoff * 2).min(MAX_BACKOFF);
    }
}

async fn connect_and_forward(
    client: &redis::Client,
    channels: &[(String, Channel)],
    instance_prefix: [u8; 16],
    sender: &mpsc::Sender<RemoteMessage>,
    connected: &mut bool,
    ready: &mut Option<oneshot::Sender<()>>,
    backoff: &mut Duration,
) -> anyhow::Result<()> {
    let mut pubsub = tokio::time::timeout(CONNECT_TIMEOUT, client.get_async_pubsub())
        .await
        .map_err(|_| anyhow::anyhow!("Valkey connect timed out"))??;
    for (channel, _) in channels {
        pubsub.subscribe(channel.as_str()).await?;
    }
    *backoff = INITIAL_BACKOFF;
    if let Some(signal) = ready.take() {
        let _ = signal.send(());
    }
    if *connected && sender.send(RemoteMessage::Reconnected).await.is_err() {
        return Ok(());
    }
    *connected = true;
    let mut stream = pubsub.into_on_message();
    loop {
        tokio::select! {
            () = sender.closed() => return Ok(()),
            message = stream.next() => {
                let Some(message) = message else {
                    anyhow::bail!("Valkey subscription closed");
                };
                if let Some(remote) = translate(&message, channels, &instance_prefix)
                    && sender.send(remote).await.is_err()
                {
                    return Ok(());
                }
            }
        }
    }
}

fn translate(
    message: &redis::Msg,
    channels: &[(String, Channel)],
    instance_prefix: &[u8; 16],
) -> Option<RemoteMessage> {
    let name = message.get_channel_name();
    let kind = channels
        .iter()
        .find_map(|(channel, kind)| (channel == name).then_some(*kind))?;
    let payload = message.get_payload_bytes();
    match kind {
        Channel::Doc | Channel::Awareness => {
            let body = strip_instance_prefix(payload, instance_prefix)?;
            Some(match kind {
                Channel::Doc => RemoteMessage::Doc(body.to_vec()),
                _ => RemoteMessage::Awareness(body.to_vec()),
            })
        }
        Channel::Events | Channel::Notifications => Some(RemoteMessage::Event(payload.to_vec())),
    }
}

fn strip_instance_prefix<'a>(payload: &'a [u8], instance_prefix: &[u8; 16]) -> Option<&'a [u8]> {
    let (prefix, body) = payload.split_at_checked(instance_prefix.len())?;
    (prefix != instance_prefix.as_slice()).then_some(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn instance_prefix_drops_own_echoes_and_keeps_remote_updates() {
        let mine = [1_u8; 16];
        let theirs = [2_u8; 16];
        let mut own = mine.to_vec();
        own.extend_from_slice(b"own");
        let mut remote = theirs.to_vec();
        remote.extend_from_slice(b"remote");
        assert_eq!(strip_instance_prefix(&own, &mine), None);
        assert_eq!(
            strip_instance_prefix(&remote, &mine),
            Some(b"remote".as_slice())
        );
        assert_eq!(strip_instance_prefix(b"short", &mine), None);
    }
}
