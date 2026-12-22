use crate::{
    board::changeset::{ApplyResult, RevertResult},
    fanout::RemoteMessage,
    r#gen::sync::{BoardObject, Mutation},
    persist::store::StoreError,
    ticket::Claims,
};
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
use tokio::sync::{mpsc, oneshot};
use uuid::Uuid;
use yrs::sync::protocol::Message;

pub(crate) enum Output {
    Binary(axum::body::Bytes),
    Close(u16, &'static str),
}

/// Longest backlog of unsent bytes a connection may hold before it is dropped.
pub(crate) const MAX_QUEUED_BYTES: usize = 8 * 1024 * 1024;
/// Most messages a connection may have waiting to be written.
pub(crate) const MAX_QUEUED_MESSAGES: usize = 256;

#[derive(Debug)]
pub(crate) struct QueueFull;
impl std::fmt::Display for QueueFull {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("connection output queue is full")
    }
}
impl std::error::Error for QueueFull {}

/// Sending half of a connection's output queue, bounded by message count and bytes.
#[derive(Clone)]
pub(crate) struct Outbox {
    sender: mpsc::Sender<Output>,
    queued: Arc<AtomicUsize>,
    max_bytes: usize,
}
/// Receiving half of a connection's output queue.
pub(crate) struct Inbox {
    receiver: mpsc::Receiver<Output>,
    queued: Arc<AtomicUsize>,
}
pub(crate) fn outbox(messages: usize, max_bytes: usize) -> (Outbox, Inbox) {
    let (sender, receiver) = mpsc::channel(messages);
    let queued = Arc::new(AtomicUsize::new(0));
    (
        Outbox {
            sender,
            queued: queued.clone(),
            max_bytes,
        },
        Inbox { receiver, queued },
    )
}
impl Outbox {
    /// Queues a message. Fails when the queue is full or holds too many unsent bytes.
    /// A single message is always accepted into an empty queue so a large board can still load.
    pub(crate) fn try_send(&self, message: Output) -> Result<(), QueueFull> {
        let len = match &message {
            Output::Binary(bytes) => bytes.len(),
            Output::Close(..) => 0,
        };
        let before = self.queued.fetch_add(len, Ordering::AcqRel);
        if before > 0 && before + len > self.max_bytes {
            self.queued.fetch_sub(len, Ordering::AcqRel);
            return Err(QueueFull);
        }
        self.sender.try_send(message).map_err(|_| {
            self.queued.fetch_sub(len, Ordering::AcqRel);
            QueueFull
        })
    }
}
impl Inbox {
    pub(crate) async fn recv(&mut self) -> Option<Output> {
        let message = self.receiver.recv().await;
        self.release(message.as_ref());
        message
    }
    #[cfg(test)]
    pub(crate) fn try_recv(&mut self) -> Result<Output, mpsc::error::TryRecvError> {
        let message = self.receiver.try_recv()?;
        self.release(Some(&message));
        Ok(message)
    }
    fn release(&self, message: Option<&Output>) {
        if let Some(Output::Binary(bytes)) = message {
            self.queued.fetch_sub(bytes.len(), Ordering::AcqRel);
        }
    }
}

pub(crate) type Reply<T> = oneshot::Sender<Result<T, StoreError>>;

pub(crate) enum Command {
    Join {
        id: Uuid,
        claims: Claims,
        output: Outbox,
        reply: Reply<()>,
    },
    Leave(Uuid),
    Frame(Uuid, Vec<Message>),
    Objects(Reply<Vec<BoardObject>>),
    VersionObjects {
        version: Uuid,
        reply: Reply<Vec<BoardObject>>,
    },
    Save {
        name: String,
        kind: String,
        user: Option<Uuid>,
        reply: Reply<Uuid>,
    },
    Restore {
        version: Uuid,
        actor: Uuid,
        reply: Reply<Uuid>,
    },
    Apply {
        actor: String,
        origin: String,
        mutations: Vec<Mutation>,
        reply: Reply<ApplyResult>,
    },
    Revert {
        origin: String,
        changeset_json: String,
        reply: Reply<RevertResult>,
    },
    Remote(RemoteMessage),
    Shutdown(Reply<()>),
}
