//! Cross-instance Valkey fan-out, failover, outage, and event forwarding.
mod support;
use anyhow::{Result, bail};
use futures_util::StreamExt;
use std::time::Duration;
use support::{Database, Service, Socket, next, object, send, sync_state, value};
use tokio_tungstenite::tungstenite::Message;
use yrs::{
    Doc,
    sync::{
        Awareness,
        protocol::{Message as YMessage, SyncMessage},
    },
};

fn protocol_messages(bytes: &[u8]) -> Result<Vec<YMessage>> {
    use yrs::{encoding::read::Cursor, sync::protocol::MessageReader, updates::decoder::DecoderV1};
    let mut decoder = DecoderV1::new(Cursor::new(bytes));
    Ok(MessageReader::new(&mut decoder).collect::<Result<Vec<_>, _>>()?)
}

async fn binary_within(socket: &mut Socket, duration: Duration) -> Result<Vec<u8>> {
    let message = tokio::time::timeout(duration, socket.next())
        .await?
        .ok_or_else(|| anyhow::anyhow!("socket closed"))??;
    match message {
        Message::Binary(bytes) => Ok(bytes.to_vec()),
        other => bail!("unexpected message: {other:?}"),
    }
}

async fn receive_update(socket: &mut Socket, duration: Duration) -> Result<Vec<u8>> {
    let deadline = tokio::time::Instant::now() + duration;
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        let message = tokio::time::timeout(remaining, socket.next())
            .await?
            .ok_or_else(|| anyhow::anyhow!("socket closed"))??;
        if let Message::Binary(bytes) = message
            && protocol_messages(&bytes)?.iter().any(|message| {
                matches!(
                    message,
                    YMessage::Sync(SyncMessage::Update(_) | SyncMessage::SyncStep2(_))
                )
            })
        {
            return Ok(bytes.to_vec());
        }
    }
}

#[tokio::test]
async fn two_instances_three_clients_converge_with_awareness() -> Result<()> {
    let db = Database::new().await?;
    let first = Service::start(&db, "sync-a").await?;
    let second = Service::start(&db, "sync-b").await?;
    let mut a_one = first.connect(db.board, db.user, true).await?;
    let mut a_two = first.connect(db.board, db.user, true).await?;
    let mut b_one = second.connect(db.board, db.user, true).await?;
    for socket in [&mut a_one, &mut a_two, &mut b_one] {
        next(socket).await?;
    }
    let fast = Duration::from_millis(1500);
    let first_doc = Doc::new();
    let first_update = object(&first_doc, "from-a", "fan out");
    send(
        &mut a_one,
        YMessage::Sync(SyncMessage::Update(first_update)),
    )
    .await?;
    binary_within(&mut a_one, Duration::from_secs(2)).await?;
    receive_update(&mut b_one, fast).await?;
    receive_update(&mut a_two, fast).await?;
    let second_doc = Doc::new();
    let second_update = object(&second_doc, "from-b", "back to a");
    send(
        &mut b_one,
        YMessage::Sync(SyncMessage::Update(second_update)),
    )
    .await?;
    receive_update(&mut b_one, Duration::from_secs(2)).await?;
    receive_update(&mut a_one, fast).await?;
    receive_update(&mut a_two, fast).await?;
    let mut awareness = Awareness::new(Doc::new());
    awareness.set_local_state(serde_json::json!({
        "user": {"id": db.user, "color": "#2F5FD0"},
        "cursor": {"x": 12, "y": 34}
    }))?;
    send(&mut a_one, YMessage::Awareness(awareness.update()?)).await?;
    let mut remote_awareness = false;
    let deadline = tokio::time::Instant::now() + fast;
    while tokio::time::Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        match tokio::time::timeout(remaining, b_one.next()).await {
            Ok(Some(Ok(Message::Binary(bytes)))) => {
                if protocol_messages(&bytes)?
                    .iter()
                    .any(|message| matches!(message, YMessage::Awareness(_)))
                {
                    remote_awareness = true;
                    break;
                }
            }
            Ok(Some(Ok(_))) => {}
            Ok(Some(Err(error))) => return Err(error.into()),
            Ok(None) | Err(_) => break,
        }
    }
    anyhow::ensure!(
        remote_awareness,
        "awareness did not reach the remote instance"
    );
    let a_state = value(&sync_state(&mut a_one).await?);
    let b_state = value(&sync_state(&mut b_one).await?);
    let other_state = value(&sync_state(&mut a_two).await?);
    assert_eq!(a_state, b_state);
    assert_eq!(b_state, other_state);
    assert_eq!(a_state["from-a"]["text"], "fan out");
    assert_eq!(a_state["from-b"]["text"], "back to a");
    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM board_updates WHERE board_id=$1")
        .bind(db.board)
        .fetch_one(&db.pool)
        .await?;
    assert_eq!(
        rows, 2,
        "remote instances must not persist forwarded updates"
    );
    for socket in [&mut a_one, &mut a_two, &mut b_one] {
        socket.close(None).await?;
    }
    second.stop().await?;
    first.stop().await?;
    Ok(())
}

#[tokio::test]
async fn reconnect_to_remaining_instance_keeps_acknowledged_state() -> Result<()> {
    let db = Database::new().await?;
    let first = Service::start(&db, "sync-a").await?;
    let second = Service::start(&db, "sync-b").await?;
    let mut client = first.connect(db.board, db.user, true).await?;
    next(&mut client).await?;
    let doc = Doc::new();
    let update = object(&doc, "acked", "survives failover");
    send(&mut client, YMessage::Sync(SyncMessage::Update(update))).await?;
    receive_update(&mut client, Duration::from_secs(2)).await?;
    first.stop().await?;
    let mut reconnected = second.connect(db.board, db.user, true).await?;
    next(&mut reconnected).await?;
    assert_eq!(
        value(&sync_state(&mut reconnected).await?)["acked"]["text"],
        "survives failover"
    );
    let update = object(&doc, "next", "after failover");
    send(
        &mut reconnected,
        YMessage::Sync(SyncMessage::Update(update)),
    )
    .await?;
    receive_update(&mut reconnected, Duration::from_secs(2)).await?;
    assert_eq!(
        value(&sync_state(&mut reconnected).await?)["next"]["text"],
        "after failover"
    );
    reconnected.close(None).await?;
    second.stop().await?;
    Ok(())
}

#[tokio::test]
async fn valkey_outage_keeps_local_service_and_counts_publish_errors() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start_with_valkey(&db, "isolated", "redis://127.0.0.1:1").await?;
    assert!(
        server
            .http(server.ws, "/health/ready")
            .await?
            .starts_with("HTTP/1.1 200")
    );
    let mut client = server.connect(db.board, db.user, true).await?;
    next(&mut client).await?;
    let doc = Doc::new();
    let update = object(&doc, "local", "still served");
    send(&mut client, YMessage::Sync(SyncMessage::Update(update))).await?;
    receive_update(&mut client, Duration::from_secs(2)).await?;
    assert_eq!(
        value(&sync_state(&mut client).await?)["local"]["text"],
        "still served"
    );
    let deadline = tokio::time::Instant::now() + Duration::from_secs(3);
    loop {
        let metrics = server.http(server.metrics, "/metrics").await?;
        let observed = metrics.lines().any(|line| {
            line.strip_prefix("mirro_sync_redis_publish_errors_total ")
                .is_some_and(|value| value.trim() != "0")
        });
        if observed {
            break;
        }
        if tokio::time::Instant::now() >= deadline {
            bail!("publish error metric stayed zero");
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    client.close(None).await?;
    server.stop().await?;
    Ok(())
}

async fn wait_subscribers(
    connection: &mut redis::aio::MultiplexedConnection,
    channel: &str,
    expected: i64,
) -> Result<()> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    loop {
        let values: Vec<redis::Value> = redis::cmd("PUBSUB")
            .arg("NUMSUB")
            .arg(channel)
            .query_async(connection)
            .await?;
        let count = values.get(1).map_or(0, |value| match value {
            redis::Value::Int(count) => *count,
            _ => 0,
        });
        if count >= expected {
            return Ok(());
        }
        if tokio::time::Instant::now() >= deadline {
            bail!("no subscriber for {channel}");
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

#[tokio::test]
async fn board_events_and_notifications_reach_their_sockets() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start(&db, "events").await?;
    let mut board_socket = server.connect(db.board, db.user, false).await?;
    next(&mut board_socket).await?;
    let mut notifications = server.connect_notifications(db.user).await?;
    let client = redis::Client::open(db.valkey_url.as_str())?;
    let mut connection = client.get_multiplexed_async_connection().await?;
    let board_channel = format!("mirro:board:{}:events", db.board);
    let user_channel = format!("mirro:user:{}:notifications", db.user);
    wait_subscribers(&mut connection, &board_channel, 1).await?;
    wait_subscribers(&mut connection, &user_channel, 1).await?;
    let board_payload = r#"{"type":"comment.created","board_id":"b"}"#;
    let user_payload = r#"{"type":"notification.created","id":"n"}"#;
    let _: i64 = redis::cmd("PUBLISH")
        .arg(&board_channel)
        .arg(board_payload)
        .query_async(&mut connection)
        .await?;
    let _: i64 = redis::cmd("PUBLISH")
        .arg(&user_channel)
        .arg(user_payload)
        .query_async(&mut connection)
        .await?;
    let board_frame = binary_within(&mut board_socket, Duration::from_secs(2)).await?;
    assert_eq!(board_frame.first().copied(), Some(100));
    assert!(String::from_utf8_lossy(&board_frame).contains("comment.created"));
    let notification_frame = binary_within(&mut notifications, Duration::from_secs(2)).await?;
    assert_eq!(notification_frame.first().copied(), Some(100));
    assert!(String::from_utf8_lossy(&notification_frame).contains("notification.created"));
    board_socket.close(None).await?;
    notifications.close(None).await?;
    server.stop().await?;
    Ok(())
}

#[tokio::test]
async fn membership_change_from_valkey_applies_to_open_sockets() -> Result<()> {
    let db = Database::new().await?;
    let server = Service::start(&db, "membership").await?;
    let mut editor = server.connect(db.board, db.user, true).await?;
    let other = uuid::Uuid::new_v4();
    let mut bystander = server.connect(db.board, other, true).await?;
    next(&mut editor).await?;
    next(&mut bystander).await?;
    let client = redis::Client::open(db.valkey_url.as_str())?;
    let mut connection = client.get_multiplexed_async_connection().await?;
    let channel = format!("mirro:board:{}:events", db.board);
    wait_subscribers(&mut connection, &channel, 1).await?;
    let change = |user: uuid::Uuid, caps: serde_json::Value| {
        serde_json::json!({"type":"membership.changed","board_id":db.board,"user_id":user,"caps":caps}).to_string()
    };
    // A downgrade keeps the socket open but refuses writes.
    let _: i64 = redis::cmd("PUBLISH")
        .arg(&channel)
        .arg(change(db.user, serde_json::json!(["board.read"])))
        .query_async(&mut connection)
        .await?;
    next(&mut editor).await?;
    let doc = Doc::new();
    let update = object(&doc, "denied", "after downgrade");
    send(
        &mut editor,
        YMessage::Sync(SyncMessage::Update(update.clone())),
    )
    .await?;
    let Message::Binary(bytes) = next(&mut editor).await? else {
        bail!("missing read_only error");
    };
    assert!(String::from_utf8_lossy(&bytes).contains("read_only"));
    // Removal closes only that member's socket, with a code the web client treats as final.
    let _: i64 = redis::cmd("PUBLISH")
        .arg(&channel)
        .arg(change(db.user, serde_json::Value::Null))
        .query_async(&mut connection)
        .await?;
    let close = loop {
        if let Message::Close(frame) = next(&mut editor).await? {
            break frame.map(|f| u16::from(f.code));
        }
    };
    assert_eq!(close, Some(4404));
    send(&mut bystander, YMessage::Sync(SyncMessage::Update(update))).await?;
    let state = sync_state(&mut bystander).await?;
    assert!(value(&state).to_string().contains("after downgrade"));
    server.stop().await?;
    Ok(())
}
