//! Integration tests for the load generator.

use anyhow::{Result, anyhow};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use futures_util::{SinkExt, StreamExt};
use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::broadcast,
    time::Instant,
};
use tokio_tungstenite::{
    accept_hdr_async,
    tungstenite::{
        Message as WsMessage,
        handshake::server::{ErrorResponse, Request, Response},
    },
};
use yrs::{
    Doc, ReadTxn, Transact, Update,
    encoding::read::Cursor,
    sync::protocol::{Message, MessageReader, SyncMessage},
    updates::{
        decoder::{Decode, DecoderV1},
        encoder::Encode,
    },
};

async fn read_http_request(stream: &mut TcpStream) -> Result<String> {
    let mut buffer = Vec::new();
    let mut chunk = [0_u8; 4096];
    loop {
        let read = stream.read(&mut chunk).await?;
        if read == 0 {
            break;
        }
        buffer.extend_from_slice(&chunk[..read]);
        if let Some(split) = buffer.windows(4).position(|window| window == b"\r\n\r\n") {
            let headers = String::from_utf8_lossy(&buffer[..split]).to_ascii_lowercase();
            let length = headers
                .lines()
                .find_map(|line| line.strip_prefix("content-length:"))
                .and_then(|value| value.trim().parse::<usize>().ok())
                .unwrap_or(0);
            if buffer.len() >= split + 4 + length {
                return Ok(String::from_utf8_lossy(&buffer).into_owned());
            }
        }
    }
    Ok(String::from_utf8_lossy(&buffer).into_owned())
}

fn header<'a>(request: &'a str, name: &str) -> Option<&'a str> {
    request.split("\r\n").skip(1).find_map(|line| {
        let (key, value) = line.split_once(':')?;
        key.eq_ignore_ascii_case(name).then(|| value.trim())
    })
}

fn route(request: &str, next_board: &AtomicUsize) -> (u16, String) {
    let first = request.lines().next().unwrap_or("");
    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("");
    match (method, path) {
        ("POST", "/api/eval/session") => (
            201,
            r#"{"board_id":"board-0","owner_token":"owner","editor_token":"editor"}"#.into(),
        ),
        ("POST", "/api/boards/board-0/realtime-tickets") => ticket_for(request),
        ("POST", path)
            if path.starts_with("/api/boards/") && path.ends_with("/realtime-tickets") =>
        {
            ticket_for(request)
        }
        ("GET", path) if path.starts_with("/api/boards/") => {
            (200, r#"{"workspace_id":"ws-1","id":"board-0"}"#.into())
        }
        ("POST", "/api/workspaces/ws-1/boards") => {
            let id = next_board.fetch_add(1, Ordering::SeqCst);
            (
                201,
                format!(r#"{{"workspace_id":"ws-1","id":"board-{id}"}}"#),
            )
        }
        _ => (404, r#"{"error":{"code":"not_found"}}"#.into()),
    }
}

fn ticket_for(request: &str) -> (u16, String) {
    let token = header(request, "authorization")
        .and_then(|value| value.strip_prefix("Bearer "))
        .unwrap_or("owner");
    let sub = if token == "editor" {
        "user-editor"
    } else {
        "user-owner"
    };
    let claims = URL_SAFE_NO_PAD.encode(format!(r#"{{"sub":"{sub}"}}"#));
    let ticket = format!("e30.{claims}.sig");
    (
        200,
        format!(r#"{{"ticket":"{ticket}","expires_at":"2026-12-21T00:00:00Z"}}"#),
    )
}

async fn start_mock_api() -> Result<String> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let address = format!("http://{}", listener.local_addr()?);
    tokio::spawn(async move {
        let next_board = Arc::new(AtomicUsize::new(1));
        while let Ok((mut stream, _)) = listener.accept().await {
            let next_board = Arc::clone(&next_board);
            tokio::spawn(async move {
                let Ok(request) = read_http_request(&mut stream).await else {
                    return;
                };
                let (status, body) = route(&request, &next_board);
                let response = format!(
                    "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(response.as_bytes()).await;
                let _ = stream.shutdown().await;
            });
        }
    });
    Ok(address)
}

struct BoardState {
    doc: Mutex<Doc>,
    sender: broadcast::Sender<Vec<u8>>,
}

fn decode_messages(bytes: &[u8]) -> Result<Vec<Message>> {
    let mut decoder = DecoderV1::new(Cursor::new(bytes));
    Ok(MessageReader::new(&mut decoder).collect::<Result<Vec<_>, _>>()?)
}

async fn start_mock_sync(drop_first: bool) -> Result<String> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let address = format!("ws://{}", listener.local_addr()?);
    let boards: Arc<Mutex<HashMap<String, Arc<BoardState>>>> = Arc::new(Mutex::new(HashMap::new()));
    let dropped = Arc::new(AtomicBool::new(false));
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            tokio::spawn(serve_connection(
                stream,
                Arc::clone(&boards),
                Arc::clone(&dropped),
                drop_first,
            ));
        }
    });
    Ok(address)
}

async fn serve_connection(
    stream: TcpStream,
    boards: Arc<Mutex<HashMap<String, Arc<BoardState>>>>,
    dropped: Arc<AtomicBool>,
    drop_first: bool,
) {
    let board_slot = Arc::new(Mutex::new(String::new()));
    let slot = Arc::clone(&board_slot);
    let callback = move |request: &Request,
                         response: Response|
          -> std::result::Result<Response, ErrorResponse> {
        let path = request.uri().path();
        if let Some(id) = path.strip_prefix("/v1/boards/")
            && let Ok(mut guard) = slot.lock()
        {
            id.clone_into(&mut guard);
        }
        Ok(response)
    };
    let Ok(socket) = accept_hdr_async(stream, callback).await else {
        return;
    };
    let board_id = board_slot
        .lock()
        .map(|guard| guard.clone())
        .unwrap_or_default();
    let state = {
        let Ok(mut guard) = boards.lock() else {
            return;
        };
        Arc::clone(guard.entry(board_id).or_insert_with(|| {
            let (sender, _) = broadcast::channel(4096);
            Arc::new(BoardState {
                doc: Mutex::new(Doc::new()),
                sender,
            })
        }))
    };
    let mut receiver = state.sender.subscribe();
    let initial = {
        let Ok(doc) = state.doc.lock() else {
            return;
        };
        Message::Sync(SyncMessage::SyncStep1(doc.transact().state_vector())).encode_v1()
    };
    let (mut write, mut read) = socket.split();
    if write.send(WsMessage::Binary(initial.into())).await.is_err() {
        return;
    }
    let drop_deadline = Instant::now() + Duration::from_millis(350);
    let should_drop = drop_first && !dropped.swap(true, Ordering::SeqCst);
    loop {
        tokio::select! {
            frame = read.next() => {
                let Some(Ok(frame)) = frame else {
                    break;
                };
                match frame {
                    WsMessage::Binary(bytes) => {
                        let Ok(messages) = decode_messages(&bytes) else {
                            break;
                        };
                        for message in messages {
                            if handle_message(&state, &mut write, message).await.is_err() {
                                return;
                            }
                        }
                    }
                    WsMessage::Ping(payload) => {
                        let _ = write.send(WsMessage::Pong(payload)).await;
                    }
                    WsMessage::Close(_) => break,
                    WsMessage::Pong(_) | WsMessage::Text(_) | WsMessage::Frame(_) => {}
                }
            }
            outbound = receiver.recv() => {
                match outbound {
                    Ok(bytes) => {
                        if write.send(WsMessage::Binary(bytes.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {}
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
            () = tokio::time::sleep_until(drop_deadline), if should_drop => break,
        }
    }
}

async fn handle_message(
    state: &BoardState,
    write: &mut futures_util::stream::SplitSink<
        tokio_tungstenite::WebSocketStream<TcpStream>,
        WsMessage,
    >,
    message: Message,
) -> Result<()> {
    match message {
        Message::Sync(SyncMessage::SyncStep1(sv)) => {
            let update = {
                let doc = state.doc.lock().map_err(|_| anyhow!("lock"))?;
                doc.transact().encode_state_as_update_v1(&sv)
            };
            let response = Message::Sync(SyncMessage::SyncStep2(update)).encode_v1();
            write
                .send(WsMessage::Binary(response.into()))
                .await
                .map_err(|error| anyhow!(error))?;
        }
        Message::Sync(SyncMessage::SyncStep2(update) | SyncMessage::Update(update)) => {
            {
                let doc = state.doc.lock().map_err(|_| anyhow!("lock"))?;
                let decoded = Update::decode_v1(&update)?;
                doc.transact_mut().apply_update(decoded)?;
            }
            let frame = Message::Sync(SyncMessage::Update(update)).encode_v1();
            let _ = state.sender.send(frame);
        }
        Message::Awareness(_)
        | Message::AwarenessQuery
        | Message::Auth(_)
        | Message::Custom(_, _) => {}
    }
    Ok(())
}

#[tokio::test]
async fn help_prints_usage() -> Result<()> {
    assert!(
        mirro_loadgen::run_from_args(vec!["--help".into()])
            .await?
            .is_none()
    );
    Ok(())
}

#[tokio::test]
async fn runs_against_mock_stack_and_converges() -> Result<()> {
    let api = start_mock_api().await?;
    let sync = start_mock_sync(true).await?;
    let report = mirro_loadgen::run_from_args(vec![
        "--api-url".into(),
        api,
        "--sync-url".into(),
        sync,
        "--boards".into(),
        "2".into(),
        "--editors-per-board".into(),
        "2".into(),
        "--rate".into(),
        "10".into(),
        "--duration".into(),
        "1".into(),
        "--settle".into(),
        "0.4".into(),
        "--label".into(),
        "mock".into(),
    ])
    .await?
    .ok_or_else(|| anyhow!("missing report"))?;
    assert_eq!(report["label"], "mock");
    assert_eq!(report["boards"], 2);
    assert_eq!(report["errors"], 0);
    assert_eq!(report["converged"], true);
    assert!(report["ops"]["total"].as_u64().unwrap_or(0) >= 8);
    assert!(report["observations"].as_u64().unwrap_or(0) > 0);
    assert!(report["reconnects"].as_u64().unwrap_or(0) >= 1);
    assert!(report["latency_ms"]["p95"].as_f64().is_some());
    Ok(())
}

#[tokio::test]
async fn reports_unreachable_sync_as_failed() -> Result<()> {
    let api = start_mock_api().await?;
    let report = mirro_loadgen::run_from_args(vec![
        "--api-url".into(),
        api,
        "--sync-url".into(),
        "ws://127.0.0.1:1".into(),
        "--boards".into(),
        "1".into(),
        "--editors-per-board".into(),
        "1".into(),
        "--rate".into(),
        "1".into(),
        "--duration".into(),
        "1".into(),
        "--settle".into(),
        "0".into(),
    ])
    .await?
    .ok_or_else(|| anyhow!("missing report"))?;
    assert_eq!(report["errors"], 1);
    assert_eq!(report["converged"], false);
    Ok(())
}
