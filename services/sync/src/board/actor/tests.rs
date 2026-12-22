use super::{command::Inbox, *};
use crate::{
    fanout::LocalFanout,
    persist::store::{Loaded, UpdateRow},
};
use async_trait::async_trait;
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
};
use tokio::sync::oneshot;
use yrs::{Map, MapPrelim, Text, sync::protocol::Message};

#[derive(Default)]
struct MemoryStore {
    rows: Mutex<Vec<(Vec<u8>, String)>>,
    snapshot: Mutex<Option<Vec<u8>>>,
    versions: Mutex<Vec<Vec<u8>>>,
    version_state: Mutex<Option<Vec<u8>>>,
    fail: AtomicBool,
    saved: tokio::sync::Notify,
}
#[async_trait]
impl BoardStore for MemoryStore {
    async fn load(&self, _: Uuid, after: i64) -> Result<Loaded, StoreError> {
        let rows = self
            .rows
            .lock()
            .map_err(|e| StoreError::Other(anyhow::anyhow!(e.to_string())))?;
        let updates = rows
            .iter()
            .enumerate()
            .filter_map(|(i, (data, instance_id))| {
                let seq = i64::try_from(i + 1).ok()?;
                (seq > after).then(|| UpdateRow {
                    seq,
                    data: data.clone(),
                    instance_id: instance_id.clone(),
                })
            })
            .collect();
        let snapshot = self
            .snapshot
            .lock()
            .map_err(|e| StoreError::Other(anyhow::anyhow!(e.to_string())))?
            .clone();
        Ok(Loaded {
            snapshot,
            upto: after,
            updates,
        })
    }
    async fn append(&self, _: Uuid, data: &[u8], instance: &str) -> Result<(), StoreError> {
        if self.fail.load(Ordering::SeqCst) {
            return Err(StoreError::Other(anyhow::anyhow!("database unavailable")));
        }
        self.rows
            .lock()
            .map_err(|e| StoreError::Other(anyhow::anyhow!(e.to_string())))?
            .push((data.to_vec(), instance.into()));
        Ok(())
    }
    async fn compact(&self, _: Uuid) -> Result<(), StoreError> {
        Ok(())
    }
    async fn save_version(&self, _: Uuid, version: Version<'_>) -> Result<Uuid, StoreError> {
        self.versions
            .lock()
            .map_err(|e| StoreError::Other(anyhow::anyhow!(e.to_string())))?
            .push(version.state.to_vec());
        self.saved.notify_one();
        Ok(Uuid::new_v4())
    }
    async fn load_version(&self, _: Uuid, _: Uuid) -> Result<Vec<u8>, StoreError> {
        self.version_state
            .lock()
            .map_err(|e| StoreError::Other(anyhow::anyhow!(e.to_string())))?
            .clone()
            .ok_or(StoreError::VersionNotFound)
    }
    async fn ready(&self) -> bool {
        !self.fail.load(Ordering::SeqCst)
    }
}
async fn command<T>(
    tx: &mpsc::Sender<Command>,
    build: impl FnOnce(Reply<T>) -> Command,
) -> anyhow::Result<T> {
    let (reply, receive) = oneshot::channel();
    tx.send(build(reply)).await?;
    Ok(receive.await??)
}
fn update(id: &str, text: &str) -> Vec<u8> {
    typed_update(id, "sticky", text)
}
fn typed_update(id: &str, kind: &str, text: &str) -> Vec<u8> {
    built_update(id, kind, text, |_, _| {})
}
/// An update that creates one object, with `extra` for the fields a test wants to break.
fn built_update(
    id: &str,
    kind: &str,
    text: &str,
    extra: impl FnOnce(&mut yrs::TransactionMut, &yrs::MapRef),
) -> Vec<u8> {
    let doc = Doc::new();
    let objects = doc.get_or_insert_map("objects");
    let mut txn = doc.transact_mut();
    let object = objects.insert(&mut txn, id, MapPrelim::default());
    object.insert(&mut txn, "id", id);
    object.insert(&mut txn, "type", kind);
    for (field, value) in [("x", 0), ("y", 0), ("w", 100), ("h", 50)] {
        object.insert(&mut txn, field, value);
    }
    object.insert(&mut txn, "text", yrs::TextPrelim::new(text));
    extra(&mut txn, &object);
    txn.encode_update_v1()
}
/// The state of a board that holds one object per `(id, kind, text)`.
fn board_state(objects: &[(&str, &str, &str)]) -> anyhow::Result<Vec<u8>> {
    let doc = Doc::new();
    for (id, kind, text) in objects {
        doc.transact_mut()
            .apply_update(Update::decode_v1(&typed_update(id, kind, text))?)?;
    }
    Ok(doc
        .transact()
        .encode_state_as_update_v1(&StateVector::default()))
}
/// One update that creates `count` stickies.
fn bulk_update(count: usize, text: &str) -> Vec<u8> {
    let doc = Doc::new();
    let objects = doc.get_or_insert_map("objects");
    let mut txn = doc.transact_mut();
    for index in 0..count {
        let id = format!("bulk-{index:05}");
        let object = objects.insert(&mut txn, id.as_str(), MapPrelim::default());
        object.insert(&mut txn, "id", id.as_str());
        object.insert(&mut txn, "type", "sticky");
        object.insert(&mut txn, "text", yrs::TextPrelim::new(text));
    }
    txn.encode_update_v1()
}
fn frame_update(conn: Uuid, data: Vec<u8>) -> Command {
    Command::Frame(
        conn,
        vec![Message::Sync(yrs::sync::protocol::SyncMessage::Update(
            data,
        ))],
    )
}
async fn start(store: Arc<MemoryStore>) -> anyhow::Result<Started> {
    start_with(store, MAX_QUEUED_BYTES).await
}
type Started = (
    mpsc::Sender<Command>,
    Inbox,
    tokio::task::JoinHandle<()>,
    Uuid,
);
async fn start_with(store: Arc<MemoryStore>, max_bytes: usize) -> anyhow::Result<Started> {
    let id = Uuid::new_v4();
    let actor = BoardActor::load(
        id,
        store.load(id, 0).await?,
        store,
        Arc::new(LocalFanout),
        Arc::new(Metrics::new()?),
        "test".into(),
    )?;
    let (tx, rx) = mpsc::channel(1024);
    let task = tokio::spawn(actor.run(rx));
    let conn = Uuid::new_v4();
    let (output, mut receive) = outbox(16, max_bytes);
    let claims = Claims {
        sub: Uuid::new_v4().to_string(),
        sid: Uuid::new_v4().to_string(),
        bid: Some(id.to_string()),
        caps: vec!["board.read".into(), "board.edit".into()],
        scope: "board".into(),
        name: "Test".into(),
        color: "#3355ff".into(),
        jti: Uuid::new_v4().to_string(),
        exp: 1,
    };
    command(&tx, |reply| Command::Join {
        id: conn,
        claims,
        output,
        reply,
    })
    .await?;
    receive
        .recv()
        .await
        .ok_or_else(|| anyhow::anyhow!("initial sync"))?;
    Ok((tx, receive, task, conn))
}
#[tokio::test(start_paused = true)]
async fn failed_flush_is_not_echoed_and_retries_the_same_buffer() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    store.fail.store(true, Ordering::SeqCst);
    let (tx, mut output, task, conn) = start(store.clone()).await?;
    tx.send(Command::Frame(
        conn,
        vec![Message::Sync(yrs::sync::protocol::SyncMessage::Update(
            update("pending", "retain me"),
        ))],
    ))
    .await?;
    let objects = command(&tx, Command::Objects).await?;
    assert_eq!(objects[0].text, "retain me");
    tokio::time::advance(Duration::from_secs(1)).await;
    tokio::task::yield_now().await;
    assert!(output.try_recv().is_err());
    assert!(
        store
            .rows
            .lock()
            .map_err(|e| anyhow::anyhow!(e.to_string()))?
            .is_empty()
    );
    store.fail.store(false, Ordering::SeqCst);
    tokio::time::advance(Duration::from_millis(100)).await;
    assert!(matches!(output.recv().await, Some(Output::Binary(_))));
    assert_eq!(
        store
            .rows
            .lock()
            .map_err(|e| anyhow::anyhow!(e.to_string()))?
            .len(),
        1
    );
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn size_flush_auto_version_and_idle_unload_preserve_edits() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, conn) = start(store.clone()).await?;
    let text = "x".repeat(9_000);
    tx.send(frame_update(conn, bulk_update(30, &text))).await?;
    assert!(matches!(output.recv().await, Some(Output::Binary(_))));
    assert_eq!(
        store
            .rows
            .lock()
            .map_err(|e| anyhow::anyhow!(e.to_string()))?
            .len(),
        1
    );
    tokio::time::advance(Duration::from_mins(10)).await;
    store.saved.notified().await;
    let state = store
        .versions
        .lock()
        .map_err(|e| anyhow::anyhow!(e.to_string()))?[0]
        .clone();
    let doc = Doc::new();
    doc.transact_mut()
        .apply_update(Update::decode_v1(&state)?)?;
    let saved = schema::objects(&doc, uuid::Uuid::nil());
    assert_eq!(saved.len(), 30);
    assert!(saved.iter().all(|o| o.text == text));
    tx.send(Command::Leave(conn)).await?;
    command(&tx, Command::Objects).await?;
    tokio::time::advance(Duration::from_secs(61)).await;
    task.await?;
    assert!(tx.is_closed());
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn catchup_applies_remote_snapshot_without_repersisting_it() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, _) = start(store.clone()).await?;
    let state = update("remote", "snapshot recovered");
    *store
        .snapshot
        .lock()
        .map_err(|e| anyhow::anyhow!(e.to_string()))? =
        Some(zstd::encode_all(state.as_slice(), 3)?);
    tokio::time::advance(Duration::from_secs(2)).await;
    assert!(matches!(output.recv().await, Some(Output::Binary(_))));
    let objects = command(&tx, Command::Objects).await?;
    assert_eq!(objects[0].text, "snapshot recovered");
    assert!(
        store
            .rows
            .lock()
            .map_err(|e| anyhow::anyhow!(e.to_string()))?
            .is_empty()
    );
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
fn drain(output: &mut Inbox) -> Vec<Output> {
    std::iter::from_fn(|| output.try_recv().ok()).collect()
}
fn sync_step1() -> Message {
    Message::Sync(yrs::sync::protocol::SyncMessage::SyncStep1(
        yrs::StateVector::default(),
    ))
}
fn replies(outputs: &[Output]) -> usize {
    outputs
        .iter()
        .filter(|o| matches!(o, Output::Binary(b) if b.first() == Some(&0) && b.get(1) == Some(&1)))
        .count()
}
#[tokio::test(start_paused = true)]
async fn frame_with_repeated_state_requests_is_rejected_before_any_reply() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, conn) = start(store).await?;
    for repeated in [
        vec![sync_step1(), sync_step1()],
        vec![Message::AwarenessQuery, Message::AwarenessQuery],
    ] {
        tx.send(Command::Frame(conn, repeated)).await?;
    }
    command(&tx, Command::Objects).await?;
    let outputs = drain(&mut output);
    assert_eq!(replies(&outputs), 0);
    assert!(outputs.iter().any(|o| matches!(o, Output::Close(1002, _))));
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn connection_that_keeps_asking_for_full_state_is_closed() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, conn) = start(store).await?;
    for _ in 0..6 {
        tx.send(Command::Frame(conn, vec![sync_step1()])).await?;
    }
    command(&tx, Command::Objects).await?;
    let outputs = drain(&mut output);
    assert_eq!(replies(&outputs), 5);
    assert!(outputs.iter().any(|o| matches!(o, Output::Close(4429, _))));
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn one_state_request_and_one_awareness_query_per_frame_are_answered() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, conn) = start(store).await?;
    tx.send(Command::Frame(
        conn,
        vec![sync_step1(), Message::AwarenessQuery],
    ))
    .await?;
    command(&tx, Command::Objects).await?;
    let outputs = drain(&mut output);
    assert_eq!(replies(&outputs), 1);
    assert!(!outputs.iter().any(|o| matches!(o, Output::Close(..))));
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn connection_with_too_many_unsent_bytes_is_dropped_and_its_frame_stops() -> anyhow::Result<()>
{
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, conn) = start_with(store, 4 * 1024).await?;
    let text = "x".repeat(9_000);
    tx.send(Command::Frame(
        conn,
        vec![Message::Sync(yrs::sync::protocol::SyncMessage::Update(
            update("large", &text),
        ))],
    ))
    .await?;
    // Let the edit flush, then drain its broadcast so only the replies below are queued.
    tokio::time::advance(Duration::from_millis(100)).await;
    command(&tx, Command::Objects).await?;
    drain(&mut output);
    // The first reply is accepted into the empty queue. The second does not fit.
    tx.send(Command::Frame(conn, vec![sync_step1()])).await?;
    tx.send(Command::Frame(
        conn,
        vec![
            sync_step1(),
            Message::Sync(yrs::sync::protocol::SyncMessage::Update(update(
                "late",
                "after drop",
            ))),
        ],
    ))
    .await?;
    let objects = command(&tx, Command::Objects).await?;
    assert!(objects.iter().all(|o| o.text != "after drop"));
    assert_eq!(replies(&drain(&mut output)), 1);
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}

fn error_codes(outputs: &[Output]) -> Vec<String> {
    outputs
        .iter()
        .filter_map(|o| match o {
            Output::Binary(b) => Some(String::from_utf8_lossy(b).into_owned()),
            Output::Close(..) => None,
        })
        .flat_map(|text| {
            ["validation_error", "board_full"]
                .into_iter()
                .filter(|code| text.contains(code))
                .map(str::to_owned)
                .collect::<Vec<_>>()
        })
        .collect()
}
fn ids(objects: &[crate::r#gen::sync::BoardObject]) -> Vec<&str> {
    let mut ids: Vec<&str> = objects.iter().map(|o| o.id.as_str()).collect();
    ids.sort_unstable();
    ids
}
#[tokio::test(start_paused = true)]
async fn client_objects_that_break_limits_are_removed_before_anyone_reads_them()
-> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, conn) = start(store.clone()).await?;
    let broken = [
        typed_update("unknown", "hologram", "x"),
        update("long", &"x".repeat(10_001)),
        built_update("loud", "sticky", "x", |txn, object| {
            let style = object.insert(txn, "style", MapPrelim::default());
            style.insert(txn, "fill", "f".repeat(101));
        }),
        built_update("far", "rect", "", |txn, object| {
            object.insert(txn, "x", 1e12_f64);
        }),
        built_update("unordered", "rect", "", |txn, object| {
            object.insert(txn, "z", "not a key");
        }),
        built_update("extra", "rect", "", |txn, object| {
            object.insert(txn, "notes", "unbounded");
        }),
        built_update("mismatch", "rect", "", |txn, object| {
            object.insert(txn, "points", yrs::ArrayPrelim::from([1, 2, 3, 4]));
        }),
    ];
    drain(&mut output);
    for data in broken {
        tx.send(frame_update(conn, data)).await?;
    }
    tx.send(frame_update(conn, update("fine", "keep me")))
        .await?;
    let objects = command(&tx, Command::Objects).await?;
    assert_eq!(ids(&objects), ["fine"]);
    assert_eq!(error_codes(&drain(&mut output)).len(), 7);
    tokio::time::advance(Duration::from_millis(100)).await;
    command(&tx, Command::Objects).await?;
    let doc = Doc::new();
    for (row, _) in store
        .rows
        .lock()
        .map_err(|e| anyhow::anyhow!(e.to_string()))?
        .iter()
    {
        doc.transact_mut().apply_update(Update::decode_v1(row)?)?;
    }
    let txn = doc.transact();
    let persisted = txn
        .get_map("objects")
        .map(|m| m.keys(&txn).map(str::to_owned).collect::<Vec<_>>());
    assert_eq!(persisted, Some(vec!["fine".to_owned()]));
    drop(txn);
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
/// A client doc that has created notes "a" and "b", and the update that created them.
fn client_with_notes() -> (Doc, Vec<u8>) {
    let client = Doc::new();
    let objects = client.get_or_insert_map("objects");
    let created = {
        let mut txn = client.transact_mut();
        for id in ["a", "b"] {
            let object = objects.insert(&mut txn, id, MapPrelim::default());
            object.insert(&mut txn, "id", id);
            object.insert(&mut txn, "type", "sticky");
            object.insert(&mut txn, "text", yrs::TextPrelim::new("short"));
        }
        txn.encode_update_v1()
    };
    (client, created)
}
fn edit_note(
    client: &Doc,
    id: &str,
    edit: impl FnOnce(&mut yrs::TransactionMut, yrs::MapRef) -> anyhow::Result<()>,
) -> anyhow::Result<Vec<u8>> {
    let objects = client.get_or_insert_map("objects");
    let mut txn = client.transact_mut();
    let object = objects
        .get(&txn, id)
        .and_then(|o| o.cast::<yrs::MapRef>().ok())
        .ok_or_else(|| anyhow::anyhow!("object {id}"))?;
    edit(&mut txn, object)?;
    Ok(txn.encode_update_v1())
}
#[tokio::test(start_paused = true)]
async fn merged_edits_past_the_text_limit_are_cut_back_without_losing_the_note()
-> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, conn) = start(store.clone()).await?;
    let (client, created) = client_with_notes();
    tx.send(frame_update(conn, created)).await?;
    let edit = edit_note(&client, "a", |txn, object| {
        let text = object
            .get(txn, "text")
            .and_then(|t| t.cast::<yrs::TextRef>().ok())
            .ok_or_else(|| anyhow::anyhow!("text of a"))?;
        text.push(txn, &"é".repeat(10_000));
        Ok(())
    })?;
    tx.send(frame_update(conn, edit)).await?;
    let current = command(&tx, Command::Objects).await?;
    assert_eq!(ids(&current), ["a", "b"]);
    let note = current.iter().find(|o| o.id == "a").map(|o| o.text.clone());
    assert_eq!(note.map(|t| t.chars().count()), Some(10_000));
    assert_eq!(error_codes(&drain(&mut output)), ["validation_error"]);
    tokio::time::advance(Duration::from_millis(100)).await;
    command(&tx, Command::Objects).await?;
    let doc = Doc::new();
    for (row, _) in store
        .rows
        .lock()
        .map_err(|e| anyhow::anyhow!(e.to_string()))?
        .iter()
    {
        doc.transact_mut().apply_update(Update::decode_v1(row)?)?;
    }
    let saved = schema::objects(&doc, uuid::Uuid::nil());
    assert_eq!(ids(&saved), ["a", "b"]);
    assert!(saved.iter().all(|o| o.text.chars().count() <= 10_000));
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn client_edit_that_breaks_another_limit_removes_only_that_object() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, conn) = start(store).await?;
    let (client, created) = client_with_notes();
    tx.send(frame_update(conn, created)).await?;
    let edit = edit_note(&client, "a", |txn, object| {
        let style = object.insert(txn, "style", MapPrelim::default());
        style.insert(txn, "fill", "f".repeat(101));
        Ok(())
    })?;
    tx.send(frame_update(conn, edit)).await?;
    let current = command(&tx, Command::Objects).await?;
    assert_eq!(ids(&current), ["b"]);
    assert_eq!(error_codes(&drain(&mut output)), ["validation_error"]);
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn client_writes_past_the_object_limit_are_trimmed_to_it() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    *store
        .snapshot
        .lock()
        .map_err(|e| anyhow::anyhow!(e.to_string()))? =
        Some(zstd::encode_all(bulk_update(19_999, "").as_slice(), 3)?);
    let (tx, mut output, task, conn) = start(store).await?;
    drain(&mut output);
    let extra = |prefix: &str| {
        let doc = Doc::new();
        let objects = doc.get_or_insert_map("objects");
        let mut txn = doc.transact_mut();
        for index in 0..3 {
            let id = format!("{prefix}-{index}");
            let object = objects.insert(&mut txn, id.as_str(), MapPrelim::default());
            object.insert(&mut txn, "id", id.as_str());
            object.insert(&mut txn, "type", "sticky");
        }
        txn.encode_update_v1()
    };
    tx.send(frame_update(conn, extra("first"))).await?;
    tx.send(frame_update(conn, extra("second"))).await?;
    let current = command(&tx, Command::Objects).await?;
    assert_eq!(current.len(), 20_000);
    assert_eq!(
        error_codes(&drain(&mut output)),
        ["board_full", "board_full"]
    );
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn malformed_objects_already_stored_do_not_block_reads_or_restore() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    {
        let mut rows = store
            .rows
            .lock()
            .map_err(|e| anyhow::anyhow!(e.to_string()))?;
        for data in [
            typed_update("unknown", "hologram", "x"),
            update("long", &"x".repeat(10_001)),
            update("fine", "keep me"),
        ] {
            rows.push((data, "other".into()));
        }
    }
    let saved = board_state(&[
        ("saved", "sticky", "from the version"),
        ("saved-unknown", "hologram", "x"),
        ("saved-long", "sticky", &"x".repeat(10_001)),
    ])?;
    *store
        .version_state
        .lock()
        .map_err(|e| anyhow::anyhow!(e.to_string()))? = Some(saved);
    let (tx, _output, task, _) = start(store).await?;
    let current = command(&tx, Command::Objects).await?;
    assert_eq!(ids(&current), ["fine", "long"]);
    let version = command(&tx, |reply| Command::VersionObjects {
        version: Uuid::new_v4(),
        reply,
    })
    .await?;
    assert_eq!(ids(&version), ["saved", "saved-long"]);
    command(&tx, |reply| Command::Restore {
        version: Uuid::new_v4(),
        actor: Uuid::new_v4(),
        reply,
    })
    .await?;
    let restored = command(&tx, Command::Objects).await?;
    assert_eq!(ids(&restored), ["saved"]);
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
/// `web_objects.hex` is the state that `@mirro/board-model` writes for a frame, a sticky inside
/// it, a rectangle, a locked ellipse, text, a connector, a path and one later edit.
#[tokio::test(start_paused = true)]
async fn objects_written_by_the_web_model_are_kept() -> anyhow::Result<()> {
    let hex = include_str!("web_objects.hex").trim();
    let bytes: Vec<u8> = (0..hex.len() / 2)
        .map(|i| u8::from_str_radix(&hex[2 * i..2 * i + 2], 16))
        .collect::<Result<_, _>>()?;
    let store = Arc::new(MemoryStore::default());
    let (tx, mut output, task, conn) = start(store).await?;
    drain(&mut output);
    tx.send(frame_update(conn, bytes)).await?;
    let current = command(&tx, Command::Objects).await?;
    assert_eq!(current.len(), 8);
    assert_eq!(error_codes(&drain(&mut output)), Vec::<String>::new());
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
/// Joins another member with the given capabilities. Returns the connection id and its output.
async fn join_member(
    tx: &mpsc::Sender<Command>,
    board: Uuid,
    sub: &str,
    caps: &[&str],
) -> anyhow::Result<(Uuid, Inbox)> {
    let id = Uuid::new_v4();
    let (output, mut receive) = outbox(16, MAX_QUEUED_BYTES);
    let claims = Claims {
        sub: sub.into(),
        sid: Uuid::new_v4().to_string(),
        bid: Some(board.to_string()),
        caps: caps.iter().map(|c| (*c).into()).collect(),
        scope: "board".into(),
        name: "Member".into(),
        color: "#3355ff".into(),
        jti: Uuid::new_v4().to_string(),
        exp: 1,
    };
    command(tx, |reply| Command::Join {
        id,
        claims,
        output,
        reply,
    })
    .await?;
    receive
        .recv()
        .await
        .ok_or_else(|| anyhow::anyhow!("initial sync"))?;
    Ok((id, receive))
}
fn membership(user: &str, caps: Option<&[&str]>) -> Command {
    let event = serde_json::json!({
        "type": "membership.changed",
        "board_id": Uuid::new_v4(),
        "user_id": user,
        "caps": caps,
    });
    Command::Remote(crate::fanout::RemoteMessage::Event(
        event.to_string().into_bytes(),
    ))
}
fn write(id: Uuid, name: &str) -> Command {
    Command::Frame(
        id,
        vec![Message::Sync(yrs::sync::protocol::SyncMessage::Update(
            update(name, name),
        ))],
    )
}
fn closed_with(outputs: &[Output], code: u16) -> bool {
    outputs
        .iter()
        .any(|o| matches!(o, Output::Close(c, _) if *c == code))
}
#[tokio::test(start_paused = true)]
async fn downgraded_member_can_no_longer_write_on_the_open_socket() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, _output, task, _) = start(store).await?;
    let user = Uuid::new_v4().to_string();
    let (member, mut output) =
        join_member(&tx, Uuid::new_v4(), &user, &["board.read", "board.edit"]).await?;
    tx.send(write(member, "before")).await?;
    tx.send(membership(&user, Some(&["board.read"]))).await?;
    tx.send(write(member, "after")).await?;
    let objects = command(&tx, Command::Objects).await?;
    assert!(objects.iter().any(|o| o.text == "before"));
    assert!(objects.iter().all(|o| o.text != "after"));
    let outputs = drain(&mut output);
    assert!(outputs.iter().any(
        |o| matches!(o, Output::Binary(b) if String::from_utf8_lossy(b).contains("read_only"))
    ));
    assert!(!closed_with(&outputs, 4404));
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn upgraded_member_can_write_on_the_open_socket() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, _output, task, _) = start(store).await?;
    let user = Uuid::new_v4().to_string();
    let (member, _output) = join_member(&tx, Uuid::new_v4(), &user, &["board.read"]).await?;
    tx.send(membership(&user, Some(&["board.read", "board.edit"])))
        .await?;
    tx.send(write(member, "promoted")).await?;
    let objects = command(&tx, Command::Objects).await?;
    assert!(objects.iter().any(|o| o.text == "promoted"));
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn removed_member_is_closed_with_a_final_code_and_other_users_are_untouched()
-> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, mut owner_output, task, owner) = start(store).await?;
    let user = Uuid::new_v4().to_string();
    let (removed, mut removed_output) =
        join_member(&tx, Uuid::new_v4(), &user, &["board.read", "board.edit"]).await?;
    let other = Uuid::new_v4().to_string();
    let (_, mut other_output) = join_member(&tx, Uuid::new_v4(), &other, &["board.read"]).await?;
    drain(&mut owner_output);
    tx.send(membership(&user, None)).await?;
    tx.send(write(removed, "late")).await?;
    tx.send(write(owner, "kept")).await?;
    let objects = command(&tx, Command::Objects).await?;
    assert!(objects.iter().all(|o| o.text != "late"));
    assert!(objects.iter().any(|o| o.text == "kept"));
    assert!(closed_with(&drain(&mut removed_output), 4404));
    assert!(!closed_with(&drain(&mut owner_output), 4404));
    assert!(!closed_with(&drain(&mut other_output), 4404));
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}
#[tokio::test(start_paused = true)]
async fn member_that_lost_read_access_is_closed() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let (tx, _output, task, _) = start(store).await?;
    let user = Uuid::new_v4().to_string();
    let (_, mut output) = join_member(&tx, Uuid::new_v4(), &user, &["board.read"]).await?;
    tx.send(membership(&user, Some(&["comment.write"]))).await?;
    command(&tx, Command::Objects).await?;
    assert!(closed_with(&drain(&mut output), 4404));
    command(&tx, Command::Shutdown).await?;
    task.await?;
    Ok(())
}

#[tokio::test]
async fn remote_presence_expires_when_its_instance_stops_renewing() -> anyhow::Result<()> {
    let store = Arc::new(MemoryStore::default());
    let id = Uuid::new_v4();
    let mut actor = BoardActor::load(
        id,
        store.load(id, 0).await?,
        store,
        Arc::new(LocalFanout),
        Arc::new(Metrics::new()?),
        "test".into(),
    )?;
    let mut remote = yrs::sync::Awareness::new(yrs::Doc::new());
    remote.set_local_state(serde_json::json!({"user": {"id": "someone", "color": "#2F5FD0"}}))?;
    let client = remote.client_id();
    let bytes = yrs::updates::encoder::Encode::encode_v1(&Message::Awareness(remote.update()?));
    actor
        .remote(crate::fanout::RemoteMessage::Awareness(bytes))
        .await?;
    let (_, state) = actor
        .awareness
        .iter()
        .find(|(id, _)| *id == client)
        .ok_or_else(|| anyhow::anyhow!("remote presence missing"))?;
    actor.expire_remote_awareness(state.last_updated + 30_000);
    assert!(actor.awareness.state::<serde_json::Value>(client).is_some());
    actor.expire_remote_awareness(state.last_updated + 61_000);
    assert!(actor.awareness.state::<serde_json::Value>(client).is_none());
    Ok(())
}
