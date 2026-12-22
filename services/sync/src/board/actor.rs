mod command;
mod connection;
mod mutation;
mod remote;
#[cfg(test)]
mod tests;
mod write;

use super::{guard::WriteGuard, schema};
use crate::{
    fanout::Fanout,
    r#gen::errors,
    metrics::Metrics,
    persist::store::{BoardStore, Loaded, StoreError, Version},
    ticket::Claims,
    ws::{limits::Limits, protocol},
};
#[cfg(test)]
use command::Reply;
pub(crate) use command::{Command, MAX_QUEUED_BYTES, MAX_QUEUED_MESSAGES, Outbox, Output, outbox};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::Duration,
};
use tokio::{
    sync::mpsc,
    time::{Instant, MissedTickBehavior},
};
use uuid::Uuid;
use yrs::{Doc, ReadTxn, StateVector, Transact, Update, sync::Awareness, updates::decoder::Decode};

struct Connection {
    claims: Claims,
    output: Outbox,
    limits: Limits,
    clients: HashSet<yrs::block::ClientID>,
}
pub(crate) struct BoardActor {
    id: Uuid,
    awareness: Awareness,
    guard: WriteGuard,
    connections: HashMap<Uuid, Connection>,
    store: Arc<dyn BoardStore>,
    fanout: Arc<dyn Fanout>,
    metrics: Arc<Metrics>,
    instance: String,
    last_seen: i64,
    pending: Vec<Vec<u8>>,
    pending_bytes: usize,
    idle_since: Instant,
    last_version: Instant,
    dirty: bool,
    /// Presence removals that other instances have not heard yet.
    departed: Vec<axum::body::Bytes>,
}
impl BoardActor {
    pub(crate) fn load(
        id: Uuid,
        loaded: Loaded,
        store: Arc<dyn BoardStore>,
        fanout: Arc<dyn Fanout>,
        metrics: Arc<Metrics>,
        instance: String,
    ) -> Result<Self, StoreError> {
        let awareness = Awareness::new(Doc::new());
        let mut actor = Self {
            id,
            guard: WriteGuard::new(awareness.doc()),
            awareness,
            connections: HashMap::new(),
            store,
            fanout,
            metrics,
            instance,
            last_seen: 0,
            pending: Vec::new(),
            pending_bytes: 0,
            idle_since: Instant::now(),
            last_version: Instant::now(),
            dirty: false,
            departed: Vec::new(),
        };
        actor
            .apply_loaded(loaded, false)
            .map_err(StoreError::Other)?;
        Ok(actor)
    }
    fn apply_loaded(&mut self, loaded: Loaded, catchup: bool) -> anyhow::Result<()> {
        if let Some(snapshot) = loaded.snapshot {
            let data = zstd::decode_all(snapshot.as_slice())?;
            self.apply(&data, "remote")?;
            if catchup {
                self.metrics.updates.with_label_values(&["remote"]).inc();
                self.broadcast(&protocol::update(&data).into());
            }
        }
        self.last_seen = self.last_seen.max(loaded.upto);
        for row in loaded.updates {
            if !catchup || row.instance_id != self.instance {
                self.apply(&row.data, "remote")?;
                if catchup {
                    self.metrics.updates.with_label_values(&["remote"]).inc();
                    self.broadcast(&protocol::update(&row.data).into());
                }
            }
            self.last_seen = self.last_seen.max(row.seq);
        }
        Ok(())
    }
    fn apply(&self, bytes: &[u8], origin: &str) -> anyhow::Result<()> {
        self.awareness
            .doc()
            .transact_mut_with(origin)
            .apply_update(Update::decode_v1(bytes)?)?;
        Ok(())
    }
    pub(crate) async fn run(mut self, mut commands: mpsc::Receiver<Command>) {
        self.metrics.boards.inc();
        let mut flush = tokio::time::interval(Duration::from_millis(100));
        let mut catchup = tokio::time::interval(Duration::from_secs(2));
        flush.set_missed_tick_behavior(MissedTickBehavior::Skip);
        catchup.set_missed_tick_behavior(MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                command=commands.recv()=>match command {
                    Some(Command::Shutdown(reply))=>{
                        let result=self.flush().await;
                        self.close_all(1012,"Service restart");
                        let _=reply.send(result);
                        break;
                    }
                    Some(command)=>self.command(command).await,
                    None=>{ if let Err(error)=self.flush().await {tracing::error!(%error,"final board flush failed");} break; }
                },
                _=flush.tick()=>{
                    if let Err(error)=self.flush().await {tracing::error!(%error,board=%self.id,"board flush failed");}
                    for bytes in std::mem::take(&mut self.departed) {self.publish(true,&bytes).await;}
                    if self.connections.is_empty() && self.idle_since.elapsed()>=Duration::from_mins(1) && self.pending.is_empty() {break;}
                },
                _=catchup.tick()=>{
                    if let Err(error)=self.catchup().await {tracing::error!(%error,board=%self.id,"board catch-up failed");}
                    self.expire_remote_awareness(unix_millis());
                    if self.dirty && self.last_version.elapsed()>=Duration::from_mins(10) {
                        match self.save("Automatic version","auto",None).await {
                            Ok(_)=>{self.last_version=Instant::now(); self.dirty=false;},
                            Err(error)=>tracing::error!(%error,"auto version failed"),
                        }
                    }
                }
            }
        }
        self.close_all(1012, "Service restart");
        self.metrics.boards.dec();
    }
    async fn command(&mut self, command: Command) {
        match command {
            Command::Join {
                id,
                claims,
                output,
                reply,
            } => {
                let result = protocol::initial(&self.awareness)
                    .map_err(StoreError::Other)
                    .and_then(|initial| {
                        output
                            .try_send(Output::Binary(initial.into()))
                            .map_err(|e| StoreError::Other(e.into()))?;
                        self.connections.insert(
                            id,
                            Connection {
                                claims,
                                output,
                                limits: Limits::default(),
                                clients: HashSet::new(),
                            },
                        );
                        self.metrics.connections.inc();
                        Ok(())
                    });
                let _ = reply.send(result);
            }
            Command::Leave(id) => self.leave(id),
            Command::Frame(id, messages) => {
                if let Err(error) = self.frame(id, messages).await {
                    tracing::warn!(%error,"board frame rejected");
                    self.send(
                        id,
                        Output::Binary(protocol::error(errors::VALIDATION_ERROR).into()),
                    );
                    self.send(id, Output::Close(1002, errors::VALIDATION_ERROR.code));
                }
            }
            Command::Objects(reply) => {
                let _ = reply.send(self.catchup().await.map(|()| {
                    schema::objects_counted(
                        self.awareness.doc(),
                        self.id,
                        &self.metrics.skipped_objects,
                    )
                }));
            }
            Command::VersionObjects { version, reply } => {
                let _ = reply.send(self.version_objects(version).await);
            }
            Command::Save {
                name,
                kind,
                user,
                reply,
            } => {
                let _ = reply.send(self.save(&name, &kind, user).await);
            }
            Command::Restore {
                version,
                actor,
                reply,
            } => {
                let _ = reply.send(self.restore_version(version, actor).await);
            }
            Command::Apply {
                actor,
                origin,
                mutations,
                reply,
            } => {
                let _ = reply.send(self.apply_mutations(&actor, &origin, &mutations).await);
            }
            Command::Revert {
                origin,
                changeset_json,
                reply,
            } => {
                let _ = reply.send(self.revert_changeset(&origin, &changeset_json).await);
            }
            Command::Remote(message) => {
                if let Err(error) = self.remote(message).await {
                    tracing::warn!(%error, board=%self.id, "remote fan-out message failed");
                }
            }
            Command::Shutdown(_) => unreachable!("shutdown is handled by the actor loop"),
        }
    }
    async fn flush(&mut self) -> Result<(), StoreError> {
        if self.pending.is_empty() {
            return Ok(());
        }
        let _timer = self.metrics.flush.start_timer();
        let merged = yrs::merge_updates_v1(self.pending.iter().map(Vec::as_slice))
            .map_err(anyhow::Error::from)?;
        self.store.append(self.id, &merged, &self.instance).await?;
        self.pending.clear();
        self.pending_bytes = 0;
        self.broadcast(&protocol::update(&merged).into());
        self.publish(false, &merged).await;
        if let Err(error) = self.store.compact(self.id).await {
            tracing::error!(%error,"board compaction failed");
        }
        Ok(())
    }
    pub(super) async fn publish(&self, awareness: bool, bytes: &[u8]) {
        if let Err(error) = self.fanout.publish(self.id, awareness, bytes).await {
            self.metrics.redis_publish_errors.inc();
            tracing::warn!(%error, board=%self.id, "Valkey publish failed");
        }
    }
    async fn catchup(&mut self) -> Result<(), StoreError> {
        let loaded = self.store.load(self.id, self.last_seen).await?;
        self.apply_loaded(loaded, true).map_err(StoreError::Other)
    }
    async fn save(
        &mut self,
        name: &str,
        kind: &str,
        user: Option<Uuid>,
    ) -> Result<Uuid, StoreError> {
        self.catchup().await?;
        self.flush().await?;
        let state = self
            .awareness
            .doc()
            .transact()
            .encode_state_as_update_v1(&StateVector::default());
        let objects = schema::object_count(self.awareness.doc()).map_err(StoreError::Other)?;
        self.store
            .save_version(
                self.id,
                Version {
                    name,
                    kind,
                    user,
                    state: &state,
                    objects,
                },
            )
            .await
    }
}

fn unix_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| {
            u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX)
        })
}
