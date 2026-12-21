use super::{
    actor::{BoardActor, Command, Output},
    changeset::{ApplyResult, RevertResult},
};
use crate::{
    fanout::{Fanout, NotificationSubscription},
    r#gen::sync::{BoardObject, Mutation},
    metrics::Metrics,
    persist::store::{BoardStore, StoreError},
    ticket::Claims,
};
use dashmap::DashMap;
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use tokio::sync::{OnceCell, RwLock, mpsc, oneshot};
use uuid::Uuid;

#[derive(Clone)]
pub(crate) struct BoardHandle {
    commands: mpsc::Sender<Command>,
}
impl BoardHandle {
    async fn request<T>(
        &self,
        build: impl FnOnce(oneshot::Sender<Result<T, StoreError>>) -> Command,
    ) -> Result<T, StoreError> {
        let (tx, rx) = oneshot::channel();
        self.commands
            .send(build(tx))
            .await
            .map_err(|e| StoreError::Other(e.into()))?;
        rx.await.map_err(|e| StoreError::Other(e.into()))?
    }
    pub(crate) async fn join(
        &self,
        id: Uuid,
        claims: Claims,
        output: mpsc::Sender<Output>,
    ) -> Result<(), StoreError> {
        self.request(|reply| Command::Join {
            id,
            claims,
            output,
            reply,
        })
        .await
    }
    pub(crate) async fn frame(
        &self,
        id: Uuid,
        messages: Vec<yrs::sync::protocol::Message>,
    ) -> Result<(), StoreError> {
        self.commands
            .send(Command::Frame(id, messages))
            .await
            .map_err(|e| StoreError::Other(e.into()))
    }
    pub(crate) async fn leave(&self, id: Uuid) {
        let _ = self.commands.send(Command::Leave(id)).await;
    }
    pub(crate) async fn objects(&self) -> Result<Vec<BoardObject>, StoreError> {
        self.request(Command::Objects).await
    }
    pub(crate) async fn version_objects(
        &self,
        version: Uuid,
    ) -> Result<Vec<BoardObject>, StoreError> {
        self.request(|reply| Command::VersionObjects { version, reply })
            .await
    }
    pub(crate) async fn save(
        &self,
        name: String,
        kind: String,
        user: Option<Uuid>,
    ) -> Result<Uuid, StoreError> {
        self.request(|reply| Command::Save {
            name,
            kind,
            user,
            reply,
        })
        .await
    }
    pub(crate) async fn restore(&self, version: Uuid, actor: Uuid) -> Result<Uuid, StoreError> {
        self.request(|reply| Command::Restore {
            version,
            actor,
            reply,
        })
        .await
    }
    pub(crate) async fn apply(
        &self,
        actor: String,
        origin: String,
        mutations: Vec<Mutation>,
    ) -> Result<ApplyResult, StoreError> {
        self.request(|reply| Command::Apply {
            actor,
            origin,
            mutations,
            reply,
        })
        .await
    }
    pub(crate) async fn revert(
        &self,
        origin: String,
        changeset_json: String,
    ) -> Result<RevertResult, StoreError> {
        self.request(|reply| Command::Revert {
            origin,
            changeset_json,
            reply,
        })
        .await
    }
    async fn shutdown(&self) -> Result<(), StoreError> {
        self.request(Command::Shutdown).await
    }
}
type Slot = Arc<OnceCell<BoardHandle>>;
pub(crate) struct Registry {
    boards: DashMap<Uuid, Slot>,
    store: Arc<dyn BoardStore>,
    fanout: Arc<dyn Fanout>,
    metrics: Arc<Metrics>,
    instance: String,
    stopping: AtomicBool,
    lifecycle: RwLock<()>,
}
impl Registry {
    pub(crate) fn new(
        store: Arc<dyn BoardStore>,
        fanout: Arc<dyn Fanout>,
        metrics: Arc<Metrics>,
        instance: String,
    ) -> Self {
        Self {
            boards: DashMap::new(),
            store,
            fanout,
            metrics,
            instance,
            stopping: AtomicBool::new(false),
            lifecycle: RwLock::new(()),
        }
    }
    pub(crate) async fn get(self: &Arc<Self>, id: Uuid) -> Result<BoardHandle, StoreError> {
        loop {
            let _guard = self.lifecycle.read().await;
            if self.stopping.load(Ordering::Acquire) {
                return Err(StoreError::Other(anyhow::anyhow!("service shutting down")));
            }
            let slot = self.boards.entry(id).or_default().clone();
            let handle = slot
                .get_or_try_init(|| async {
                    let mut subscription = self
                        .fanout
                        .subscribe_board(id)
                        .await
                        .map_err(StoreError::Other)?;
                    let loaded = self.store.load(id, 0).await?;
                    let actor = BoardActor::load(
                        id,
                        loaded,
                        self.store.clone(),
                        self.fanout.clone(),
                        self.metrics.clone(),
                        self.instance.clone(),
                    )?;
                    let (commands, rx) = mpsc::channel(1024);
                    let remote_commands = commands.clone();
                    tokio::spawn(async move {
                        loop {
                            tokio::select! {
                                () = remote_commands.closed() => break,
                                message = subscription.recv() => match message {
                                    Some(message) => {
                                        if remote_commands
                                            .send(Command::Remote(message))
                                            .await
                                            .is_err()
                                        {
                                            break;
                                        }
                                    }
                                    None => break,
                                },
                            }
                        }
                    });
                    let registry = Arc::downgrade(self);
                    let actor_slot = slot.clone();
                    tokio::spawn(async move {
                        actor.run(rx).await;
                        if let Some(registry) = registry.upgrade() {
                            registry
                                .boards
                                .remove_if(&id, |_, slot| Arc::ptr_eq(slot, &actor_slot));
                        }
                    });
                    Ok::<_, StoreError>(BoardHandle { commands })
                })
                .await?;
            if !handle.commands.is_closed() {
                return Ok(handle.clone());
            }
            self.boards
                .remove_if(&id, |_, current| Arc::ptr_eq(current, &slot));
        }
    }
    pub(crate) async fn shutdown(&self) {
        let guard = self.lifecycle.write().await;
        self.stopping.store(true, Ordering::Release);
        let handles: Vec<_> = self
            .boards
            .iter()
            .filter_map(|v| v.value().get().cloned())
            .collect();
        drop(guard);
        futures_util::future::join_all(handles.iter().map(BoardHandle::shutdown))
            .await
            .into_iter()
            .filter_map(Result::err)
            .for_each(|error| tracing::error!(%error,"shutdown flush failed"));
    }
    pub(crate) async fn subscribe_notifications(
        &self,
        user: Uuid,
    ) -> anyhow::Result<NotificationSubscription> {
        self.fanout.subscribe_notifications(user).await
    }
    pub(crate) async fn ready(&self) -> bool {
        !self.stopping.load(Ordering::Acquire) && self.store.ready().await
    }
}
