//! Editors persist auxiliary root maps. Read-only sockets cannot modify them.
mod support;

use anyhow::{Result, bail};
use support::{Database, Service, next, send, sync_state};
use tokio_tungstenite::tungstenite::Message;
use yrs::sync::protocol::{Message as YMessage, SyncMessage};
use yrs::{Array, ArrayPrelim, Doc, Map, MapPrelim, ReadTxn, Transact, types::ToJson};

fn roots(doc: &Doc) -> serde_json::Value {
    let txn = doc.transact();
    serde_json::json!({
        "session": txn.get_map("session").map(|map| map.to_json(&txn)),
        "reactions": txn.get_map("reactions").map(|map| map.to_json(&txn)),
    })
}

#[tokio::test]
async fn editor_session_maps_survive_restart_and_viewer_writes_are_dropped() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start(&db, "session-maps").await?;
    let mut editor = server.connect(db.board, db.user, true).await?;
    next(&mut editor).await?;
    let doc = Doc::new();
    let session = doc.get_or_insert_map("session");
    let reactions = doc.get_or_insert_map("reactions");
    let data = {
        let mut txn = doc.transact_mut();
        session.insert(&mut txn, "voting", serde_json::from_value::<yrs::Any>(serde_json::json!({
            "active": true, "perPerson": 3, "startedBy": db.user.to_string(), "startedAt": 1000, "revealed": false
        }))?);
        let votes = session.insert(&mut txn, "votes", MapPrelim::default());
        let mine = votes.insert(&mut txn, db.user.to_string(), ArrayPrelim::default());
        mine.push_back(&mut txn, "note-1");
        session.insert(
            &mut txn,
            "timer",
            serde_json::from_value::<yrs::Any>(serde_json::json!({
                "endsAt": 61000, "durationMs": 60000, "startedBy": db.user.to_string()
            }))?,
        );
        let note = reactions.insert(&mut txn, "note-1", MapPrelim::default());
        note.insert(&mut txn, "heart", ArrayPrelim::from([db.user.to_string()]));
        txn.encode_update_v1()
    };
    send(&mut editor, YMessage::Sync(SyncMessage::Update(data))).await?;
    assert_eq!(roots(&sync_state(&mut editor).await?), roots(&doc));
    editor.close(None).await?;
    server.stop().await?;

    let restarted = Service::start(&db, "session-maps-restart").await?;
    let mut viewer = restarted.connect(db.board, db.user, false).await?;
    next(&mut viewer).await?;
    let denied_doc = sync_state(&mut viewer).await?;
    assert_eq!(roots(&denied_doc), roots(&doc));
    let session = denied_doc.get_or_insert_map("session");
    let reactions = denied_doc.get_or_insert_map("reactions");
    let denied = {
        let mut txn = denied_doc.transact_mut();
        session.insert(&mut txn, "timer", yrs::Any::Null);
        reactions.remove(&mut txn, "note-1");
        txn.encode_update_v1()
    };
    send(&mut viewer, YMessage::Sync(SyncMessage::Update(denied))).await?;
    let Message::Binary(error) = next(&mut viewer).await? else {
        bail!("missing read-only error");
    };
    assert!(String::from_utf8_lossy(&error).contains("read_only"));
    assert_eq!(roots(&sync_state(&mut viewer).await?), roots(&doc));
    viewer.close(None).await?;
    restarted.stop().await?;
    Ok(())
}
