//! Socket authorization, durability, compaction, and transport limits against Postgres.
mod support;
use anyhow::Result;
use futures_util::SinkExt;
use support::{Database, Service, next, object, send, sync_state, value};
use tokio_tungstenite::tungstenite::Message;
use yrs::{
    Doc, Map, Transact,
    sync::protocol::{Message as YMessage, SyncMessage},
};

fn protocol_messages(bytes: &[u8]) -> Result<Vec<YMessage>> {
    use yrs::{encoding::read::Cursor, sync::protocol::MessageReader, updates::decoder::DecoderV1};
    let mut decoder = DecoderV1::new(Cursor::new(bytes));
    Ok(MessageReader::new(&mut decoder).collect::<Result<Vec<_>, _>>()?)
}

#[tokio::test]
async fn awareness_requires_identity_and_connection_ownership() -> Result<()> {
    use yrs::sync::Awareness;
    let db = Database::new().await?;
    let server = Service::start(&db, "presence").await?;
    let mut first = server.connect(db.board, db.user, false).await?;
    let other = uuid::Uuid::new_v4();
    let mut second = server.connect(db.board, other, false).await?;
    next(&mut first).await?;
    next(&mut second).await?;
    let mut awareness = Awareness::new(Doc::new());
    awareness.set_local_state(
        serde_json::json!({"user":{"id":db.user,"color":"#2F5FD0"},"cursor":{"x":12,"y":34}}),
    )?;
    send(&mut first, YMessage::Awareness(awareness.update()?)).await?;
    assert!(matches!(next(&mut first).await?, Message::Binary(_)));
    let Message::Binary(bytes) = next(&mut second).await? else {
        anyhow::bail!("missing remote awareness");
    };
    assert!(
        protocol_messages(&bytes)?
            .iter()
            .any(|m| matches!(m, YMessage::Awareness(_)))
    );
    awareness.set_local_state(serde_json::json!({"user":{"id":other,"color":"#2F5FD0"}}))?;
    send(&mut second, YMessage::Awareness(awareness.update()?)).await?;
    let Message::Binary(bytes) = next(&mut second).await? else {
        anyhow::bail!("missing identity error");
    };
    assert!(String::from_utf8_lossy(&bytes).contains("validation_error"));
    let Message::Close(Some(close)) = next(&mut second).await? else {
        anyhow::bail!("missing ownership close");
    };
    assert_eq!(u16::from(close.code), 1002);
    let mut spoof = server.connect(db.board, db.user, false).await?;
    next(&mut spoof).await?;
    let mut forged = Awareness::new(Doc::new());
    forged.set_local_state(serde_json::json!({"user":{"id":other,"color":"#2F5FD0"}}))?;
    send(&mut spoof, YMessage::Awareness(forged.update()?)).await?;
    next(&mut spoof).await?;
    let Message::Close(Some(close)) = next(&mut spoof).await? else {
        anyhow::bail!("missing identity close");
    };
    assert_eq!(u16::from(close.code), 1002);
    first.close(None).await?;
    server.stop().await?;
    Ok(())
}

#[tokio::test]
async fn poll_recovers_a_remote_update_without_a_local_write() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start(&db, "poll").await?;
    let mut socket = server.connect(db.board, db.user, true).await?;
    next(&mut socket).await?;
    let doc = Doc::new();
    let data = object(&doc, "remote", "recovered by the two-second poll");
    sqlx::query("INSERT INTO board_updates(board_id,data,instance_id) VALUES($1,$2,'other')")
        .bind(db.board)
        .bind(data)
        .execute(&db.pool)
        .await?;
    let Message::Binary(bytes) = next(&mut socket).await? else {
        anyhow::bail!("missing catch-up update");
    };
    assert!(
        protocol_messages(&bytes)?
            .iter()
            .any(|m| matches!(m, YMessage::Sync(SyncMessage::Update(_))))
    );
    assert_eq!(value(&sync_state(&mut socket).await?), value(&doc));
    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM board_updates WHERE board_id=$1")
        .bind(db.board)
        .fetch_one(&db.pool)
        .await?;
    assert_eq!(rows, 1);
    server.stop().await?;
    Ok(())
}

#[tokio::test]
async fn grpc_rejects_invalid_input_and_retains_fifty_auto_versions() -> Result<()> {
    use mirro_sync::r#gen::sync as rpc;
    let db = Database::new().await?;
    let server = Service::start(&db, "versions").await?;
    for id in ["invalid".to_owned(), uuid::Uuid::new_v4().to_string()] {
        let error = server
            .rpc::<_, rpc::GetObjectsResponse>(
                "/mirro.sync.v1.BoardSync/GetObjects",
                rpc::GetObjectsRequest { board_id: id },
            )
            .await
            .err()
            .ok_or_else(|| anyhow::anyhow!("missing not found"))?;
        assert_eq!(error.code(), tonic::Code::NotFound);
    }
    let invalid = rpc::SaveVersionRequest {
        board_id: db.board.to_string(),
        name: "Invalid".into(),
        kind: 0,
        created_by: None,
    };
    let error = server
        .rpc::<_, rpc::SaveVersionResponse>("/mirro.sync.v1.BoardSync/SaveVersion", invalid)
        .await
        .err()
        .ok_or_else(|| anyhow::anyhow!("missing validation error"))?;
    assert_eq!(error.code(), tonic::Code::InvalidArgument);
    let second = Service::start(&db, "versions-second").await?;
    let saves = (0..51).map(|index| {
        let service = if index % 2 == 0 { &server } else { &second };
        service.rpc::<_, rpc::SaveVersionResponse>(
            "/mirro.sync.v1.BoardSync/SaveVersion",
            rpc::SaveVersionRequest {
                board_id: db.board.to_string(),
                name: format!("Auto {index}"),
                kind: rpc::VersionKind::Auto.into(),
                created_by: None,
            },
        )
    });
    for result in futures_util::future::join_all(saves).await {
        result?;
    }
    second.stop().await?;
    let count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM board_versions WHERE board_id=$1 AND kind='auto'")
            .bind(db.board)
            .fetch_one(&db.pool)
            .await?;
    assert_eq!(count, 50);
    sqlx::query("UPDATE boards SET deleted_at=now() WHERE id=$1")
        .bind(db.board)
        .execute(&db.pool)
        .await?;
    let error = server
        .rpc::<_, rpc::GetObjectsResponse>(
            "/mirro.sync.v1.BoardSync/GetObjects",
            rpc::GetObjectsRequest {
                board_id: db.board.to_string(),
            },
        )
        .await
        .err()
        .ok_or_else(|| anyhow::anyhow!("deleted board remained readable"))?;
    assert_eq!(error.code(), tonic::Code::NotFound);
    server.stop().await?;
    Ok(())
}

async fn viewer_cannot_write(server: &Service, db: &Database) -> Result<()> {
    let mut viewer = server.connect(db.board, db.user, false).await?;
    next(&mut viewer).await?;
    let denied = object(&Doc::new(), "denied", "must not persist");
    for i in 0..20 {
        send(
            &mut viewer,
            YMessage::Sync(SyncMessage::Update(denied.clone())),
        )
        .await?;
        let Message::Binary(error) = next(&mut viewer).await? else {
            anyhow::bail!("expected read-only error");
        };
        assert!(String::from_utf8_lossy(&error).contains("read_only"));
        if i == 19 {
            let Message::Close(Some(close)) = next(&mut viewer).await? else {
                anyhow::bail!("expected close");
            };
            assert_eq!(u16::from(close.code), 4403);
        }
    }
    Ok(())
}

async fn transport_limits(server: &Service, db: &Database) -> Result<()> {
    let mut large = server.connect(db.board, db.user, true).await?;
    next(&mut large).await?;
    large
        .send(Message::Binary(vec![0; 2 * 1024 * 1024 + 1].into()))
        .await?;
    let Message::Close(Some(close)) = next(&mut large).await? else {
        anyhow::bail!("size limit must close");
    };
    assert_eq!(u16::from(close.code), 1009);
    let mut fast = server.connect(db.board, db.user, true).await?;
    next(&mut fast).await?;
    for _ in 0..201 {
        fast.send(Message::Binary(Vec::new().into())).await?;
    }
    let Message::Close(Some(close)) = next(&mut fast).await? else {
        anyhow::bail!("rate limit must close");
    };
    assert_eq!(u16::from(close.code), 4429);
    let missing = uuid::Uuid::new_v4();
    let mut missing_socket = server.connect(missing, db.user, true).await?;
    let Message::Close(Some(close)) = next(&mut missing_socket).await? else {
        anyhow::bail!("missing board close");
    };
    assert_eq!(u16::from(close.code), 4404);
    let mut invalid = server
        .connect_token(db.board, "invalid", "http://localhost:5173")
        .await?;
    let Message::Close(Some(close)) = next(&mut invalid).await? else {
        anyhow::bail!("invalid ticket close");
    };
    assert_eq!(u16::from(close.code), 4401);
    assert!(
        server
            .connect_token(db.board, "invalid", "https://attacker.example")
            .await
            .is_err()
    );
    Ok(())
}

async fn compaction_preserves_state(
    db: &Database,
    doc: &Doc,
    editor: &mut support::Socket,
) -> Result<()> {
    use yrs::{Update, updates::decoder::Decode};
    let map = doc.get_or_insert_map("meta");
    let updates: Vec<Vec<u8>> = (0..501)
        .map(|i| {
            let mut txn = doc.transact_mut();
            map.insert(&mut txn, "title", format!("edit {i}"));
            txn.encode_update_v1()
        })
        .collect();
    sqlx::query("INSERT INTO board_updates(board_id,data,instance_id) SELECT $1,data,'external' FROM unnest($2::bytea[]) AS data").bind(db.board).bind(updates).execute(&db.pool).await?;
    let update = object(doc, "two", "compacted");
    send(editor, YMessage::Sync(SyncMessage::SyncStep2(update))).await?;
    next(editor).await?;
    // A sync request is ordered after compaction in the board actor.
    let _ = sync_state(editor).await?;
    let state: Vec<u8> = sqlx::query_scalar("SELECT state FROM board_snapshots WHERE board_id=$1")
        .bind(db.board)
        .fetch_one(&db.pool)
        .await?;
    let snapshot = Doc::new();
    snapshot
        .transact_mut()
        .apply_update(Update::decode_v1(&zstd::decode_all(state.as_slice())?)?)?;
    assert_eq!(value(&snapshot), value(doc));
    Ok(())
}

#[tokio::test]
async fn viewer_drops_persisted_echo_restart_compaction_and_limits() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start(&db, "first").await?;
    assert!(
        server
            .http(server.ws, "/health/live")
            .await?
            .starts_with("HTTP/1.1 200")
    );
    assert!(
        server
            .http(server.ws, "/health/ready")
            .await?
            .starts_with("HTTP/1.1 200")
    );
    viewer_cannot_write(&server, &db).await?;
    let mut editor = server.connect(db.board, db.user, true).await?;
    next(&mut editor).await?;
    let doc = Doc::new();
    let update = object(&doc, "one", "durable");
    send(&mut editor, YMessage::Sync(SyncMessage::Update(update))).await?;
    assert!(matches!(next(&mut editor).await?, Message::Binary(_)));
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM board_updates WHERE board_id=$1")
        .bind(db.board)
        .fetch_one(&db.pool)
        .await?;
    assert_eq!(count, 1);
    let restored = sync_state(&mut editor).await?;
    assert_eq!(value(&restored)["one"]["text"], "durable");
    assert!(value(&restored).get("denied").is_none());
    assert!(
        server
            .http(server.metrics, "/metrics")
            .await?
            .contains("mirro_sync_connections")
    );
    let objects: mirro_sync::r#gen::sync::GetObjectsResponse = server
        .rpc(
            "/mirro.sync.v1.BoardSync/GetObjects",
            mirro_sync::r#gen::sync::GetObjectsRequest {
                board_id: db.board.to_string(),
            },
        )
        .await?;
    assert_eq!(objects.objects[0].text, "durable");
    assert_eq!(objects.objects[0].created_at, 42);
    let version: mirro_sync::r#gen::sync::SaveVersionResponse = server
        .rpc(
            "/mirro.sync.v1.BoardSync/SaveVersion",
            mirro_sync::r#gen::sync::SaveVersionRequest {
                board_id: db.board.to_string(),
                name: "Manual".into(),
                kind: mirro_sync::r#gen::sync::VersionKind::Manual.into(),
                created_by: Some(db.user.to_string()),
            },
        )
        .await?;
    let saved: i64 = sqlx::query_scalar("SELECT count(*) FROM board_versions WHERE id=$1")
        .bind(uuid::Uuid::parse_str(&version.version_id)?)
        .fetch_one(&db.pool)
        .await?;
    assert_eq!(saved, 1);
    server.stop().await?;
    let Message::Close(Some(close)) = next(&mut editor).await? else {
        anyhow::bail!("expected restart close");
    };
    assert_eq!(u16::from(close.code), 1012);
    let server = Service::start(&db, "second").await?;
    let mut editor = server.connect(db.board, db.user, true).await?;
    next(&mut editor).await?;
    assert_eq!(
        value(&sync_state(&mut editor).await?)["one"]["text"],
        "durable"
    );
    compaction_preserves_state(&db, &doc, &mut editor).await?;
    transport_limits(&server, &db).await?;
    editor.close(None).await?;
    server.stop().await?;
    Ok(())
}
