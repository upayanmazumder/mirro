use crate::{api, latency::Latency, model};
use anyhow::{Context, Result, bail};
use futures_util::{SinkExt, StreamExt, stream::SplitSink, stream::SplitStream};
use serde_json::json;
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
use std::time::Duration;
use tokio::{
    net::TcpStream,
    sync::Barrier,
    time::{Instant, MissedTickBehavior},
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream,
    tungstenite::{Message as WsMessage, client::IntoClientRequest, http::HeaderValue},
};
use yrs::{
    Doc, ReadTxn, Transact, Update,
    encoding::read::Cursor,
    sync::{
        Awareness,
        protocol::{Message, MessageReader, SyncMessage},
    },
    updates::{
        decoder::{Decode, DecoderV1},
        encoder::{Encode, Encoder, EncoderV1},
    },
};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;
type Sink = SplitSink<Socket, WsMessage>;
type Stream = SplitStream<Socket>;

#[derive(Clone, Debug)]
pub(crate) struct EditorSpec {
    pub(crate) board: usize,
    pub(crate) editor: usize,
    pub(crate) board_id: String,
    pub(crate) token: String,
}

pub(crate) struct SharedState {
    pub(crate) api_url: String,
    pub(crate) sync_urls: Vec<String>,
    pub(crate) origin: String,
    pub(crate) rate: f64,
    pub(crate) duration: Duration,
    pub(crate) settle: Duration,
    pub(crate) latency: Arc<Latency>,
    pub(crate) barrier: Arc<Barrier>,
    pub(crate) next_url: AtomicUsize,
}

#[derive(Debug)]
pub(crate) struct Outcome {
    pub(crate) board: usize,
    pub(crate) created: usize,
    pub(crate) moved: usize,
    pub(crate) reconnects: usize,
    pub(crate) hash: String,
    pub(crate) objects: usize,
}

#[derive(Default)]
struct Progress {
    created: usize,
    moved: usize,
    sequence: u64,
    objects: Vec<String>,
    reconnects: usize,
}

pub(crate) async fn run(spec: EditorSpec, shared: Arc<SharedState>) -> Result<Outcome> {
    let doc = Doc::new();
    model::install_observer(&doc, spec.board, spec.editor, Arc::clone(&shared.latency));
    let mut awareness = Awareness::new(doc);
    let mut progress = Progress::default();
    let opened = open(&shared, &spec, &mut awareness).await;
    let (first_socket, mut user_id) = match opened {
        Ok(value) => {
            shared.barrier.wait().await;
            value
        }
        Err(error) => {
            shared.barrier.wait().await;
            return Err(error);
        }
    };
    let deadline = Instant::now() + shared.duration;
    let period = Duration::from_secs_f64(1.0 / shared.rate);
    let offset = Duration::from_secs_f64(period.as_secs_f64() * coord(spec.editor % 5) / 5.0);
    let mut ticker = tokio::time::interval_at(Instant::now() + offset, period);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let (mut sink, mut stream) = first_socket.split();
    drive(
        &spec,
        &shared,
        &mut awareness,
        &mut progress,
        &mut user_id,
        &mut sink,
        &mut stream,
        deadline,
        &mut ticker,
    )
    .await?;
    settle(
        &spec,
        &shared,
        &mut awareness,
        &mut progress,
        &mut user_id,
        &mut sink,
        &mut stream,
    )
    .await?;
    let (hash, objects) = model::canonical_hash(awareness.doc());
    Ok(Outcome {
        board: spec.board,
        created: progress.created,
        moved: progress.moved,
        reconnects: progress.reconnects,
        hash,
        objects,
    })
}

#[allow(
    clippy::too_many_arguments,
    reason = "The editor session state is shared across helpers without extra wrapper structs"
)]
async fn drive(
    spec: &EditorSpec,
    shared: &SharedState,
    awareness: &mut Awareness,
    progress: &mut Progress,
    user_id: &mut String,
    sink: &mut Sink,
    stream: &mut Stream,
    deadline: Instant,
    ticker: &mut tokio::time::Interval,
) -> Result<()> {
    loop {
        if Instant::now() >= deadline {
            return Ok(());
        }
        let mut lost = false;
        tokio::select! {
            _ = ticker.tick() => {
                if Instant::now() >= deadline {
                    return Ok(());
                }
                let frames = perform_op(spec, shared, awareness, progress, user_id)?;
                for frame in frames {
                    if sink.send(WsMessage::Binary(frame.into())).await.is_err() {
                        lost = true;
                        break;
                    }
                }
            }
            frame = stream.next() => match frame {
                Some(Ok(frame)) => {
                    if handle_frame(frame, awareness, sink).await? {
                        lost = true;
                    }
                }
                Some(Err(_)) | None => lost = true,
            }
        }
        if lost {
            if Instant::now() >= deadline {
                return Ok(());
            }
            progress.reconnects += 1;
            let (next_socket, next_user) = reconnect(shared, spec, awareness, deadline).await?;
            *user_id = next_user;
            (*sink, *stream) = next_socket.split();
        }
    }
}

#[allow(
    clippy::too_many_arguments,
    reason = "The editor session state is shared across helpers without extra wrapper structs"
)]
async fn settle(
    spec: &EditorSpec,
    shared: &SharedState,
    awareness: &mut Awareness,
    progress: &mut Progress,
    user_id: &mut String,
    sink: &mut Sink,
    stream: &mut Stream,
) -> Result<()> {
    let settle_deadline = Instant::now() + shared.settle;
    while Instant::now() < settle_deadline {
        let mut lost = false;
        tokio::select! {
            () = tokio::time::sleep_until(settle_deadline) => break,
            frame = stream.next() => match frame {
                Some(Ok(frame)) => {
                    if handle_frame(frame, awareness, sink).await? {
                        lost = true;
                    }
                }
                Some(Err(_)) | None => lost = true,
            }
        }
        if lost {
            if Instant::now() >= settle_deadline {
                break;
            }
            progress.reconnects += 1;
            let (next_socket, next_user) =
                reconnect(shared, spec, awareness, settle_deadline).await?;
            *user_id = next_user;
            (*sink, *stream) = next_socket.split();
        }
    }
    Ok(())
}

fn coord(value: usize) -> f64 {
    f64::from(u32::try_from(value).unwrap_or(u32::MAX))
}

fn perform_op(
    spec: &EditorSpec,
    shared: &SharedState,
    awareness: &mut Awareness,
    progress: &mut Progress,
    user_id: &str,
) -> Result<Vec<Vec<u8>>> {
    let sequence = progress.sequence;
    progress.sequence = sequence.saturating_add(1);
    let marker = model::marker(spec.board, spec.editor, sequence);
    let index = usize::try_from(sequence).unwrap_or(usize::MAX);
    let x = coord((index % 200) * 30 + spec.editor * 220);
    let y = coord((spec.editor % 100) * 120 + (index % 100) * 15);
    let update = if progress.objects.is_empty() || sequence.is_multiple_of(5) {
        let id = model::ulid();
        let order = progress.created + spec.editor * 100_000;
        let update = model::apply_create(awareness.doc(), &id, order, x, y, &marker, user_id);
        progress.created += 1;
        progress.objects.push(id);
        update
    } else {
        let position = (index + spec.editor) % progress.objects.len();
        let id = progress.objects[position].clone();
        let update = model::apply_move(awareness.doc(), &id, x, y, &marker);
        progress.moved += 1;
        update
    };
    shared.latency.record_apply(marker);
    awareness.set_local_state(json!({
        "user": {"id": user_id},
        "cursor": {"x": x, "y": y}
    }))?;
    Ok(vec![
        Message::Sync(SyncMessage::Update(update)).encode_v1(),
        Message::Awareness(awareness.update_with_clients([awareness.client_id()])?).encode_v1(),
    ])
}

async fn handle_frame(
    frame: WsMessage,
    awareness: &mut Awareness,
    sink: &mut Sink,
) -> Result<bool> {
    match frame {
        WsMessage::Binary(bytes) => {
            let messages = protocol_messages(&bytes)?;
            let responses = handle_messages(awareness, messages)?;
            for response in responses {
                sink.send(WsMessage::Binary(response.encode_v1().into()))
                    .await?;
            }
            Ok(false)
        }
        WsMessage::Ping(payload) => {
            sink.send(WsMessage::Pong(payload)).await?;
            Ok(false)
        }
        WsMessage::Pong(_) | WsMessage::Frame(_) => Ok(false),
        WsMessage::Close(_) => Ok(true),
        WsMessage::Text(_) => bail!("unexpected text WebSocket frame"),
    }
}

fn handle_messages(awareness: &mut Awareness, messages: Vec<Message>) -> Result<Vec<Message>> {
    let mut responses = Vec::new();
    for message in messages {
        match message {
            Message::Sync(SyncMessage::SyncStep1(sv)) => {
                let update = awareness.doc().transact().encode_state_as_update_v1(&sv);
                responses.push(Message::Sync(SyncMessage::SyncStep2(update)));
            }
            Message::Sync(SyncMessage::SyncStep2(update) | SyncMessage::Update(update)) => {
                let decoded = Update::decode_v1(&update)?;
                awareness.doc().transact_mut().apply_update(decoded)?;
            }
            Message::Awareness(update) => awareness.apply_update(update)?,
            Message::AwarenessQuery => responses.push(Message::Awareness(
                awareness.update_with_clients([awareness.client_id()])?,
            )),
            Message::Auth(Some(reason)) => bail!("sync auth denied: {reason}"),
            Message::Auth(None) | Message::Custom(_, _) => {}
        }
    }
    Ok(responses)
}

fn protocol_messages(bytes: &[u8]) -> Result<Vec<Message>> {
    let mut decoder = DecoderV1::new(Cursor::new(bytes));
    Ok(MessageReader::new(&mut decoder).collect::<Result<Vec<_>, _>>()?)
}

async fn open(
    shared: &SharedState,
    spec: &EditorSpec,
    awareness: &mut Awareness,
) -> Result<(Socket, String)> {
    let ticket = api::fetch_ticket(&shared.api_url, &spec.token, &spec.board_id).await?;
    let user_id = api::jwt_subject(&ticket)?;
    awareness.set_local_state(json!({
        "user": {"id": user_id},
        "cursor": {"x": 0.0, "y": 0.0}
    }))?;
    let index = shared.next_url.fetch_add(1, Ordering::Relaxed) % shared.sync_urls.len();
    let base = &shared.sync_urls[index];
    let url = format!(
        "{}/v1/boards/{}?ticket={ticket}",
        base.trim_end_matches('/'),
        spec.board_id
    );
    let mut request = url.into_client_request()?;
    request
        .headers_mut()
        .insert("origin", HeaderValue::from_str(&shared.origin)?);
    let (mut socket, _) = tokio::time::timeout(
        Duration::from_secs(10),
        tokio_tungstenite::connect_async(request),
    )
    .await
    .context("WebSocket connect timed out")??;
    let mut encoder = EncoderV1::new();
    Message::Sync(SyncMessage::SyncStep1(
        awareness.doc().transact().state_vector(),
    ))
    .encode(&mut encoder);
    Message::Awareness(awareness.update_with_clients([awareness.client_id()])?)
        .encode(&mut encoder);
    socket
        .send(WsMessage::Binary(encoder.to_vec().into()))
        .await?;
    handshake(&mut socket, awareness).await?;
    Ok((socket, user_id))
}

async fn handshake(socket: &mut Socket, awareness: &mut Awareness) -> Result<()> {
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut synced = false;
    while !synced {
        let frame = tokio::time::timeout_at(deadline, socket.next())
            .await
            .context("sync handshake timed out")?;
        let frame = frame.ok_or_else(|| anyhow::anyhow!("socket closed during handshake"))??;
        match frame {
            WsMessage::Binary(bytes) => {
                let messages = protocol_messages(&bytes)?;
                if messages
                    .iter()
                    .any(|message| matches!(message, Message::Sync(SyncMessage::SyncStep2(_))))
                {
                    synced = true;
                }
                let responses = handle_messages(awareness, messages)?;
                for response in responses {
                    socket
                        .send(WsMessage::Binary(response.encode_v1().into()))
                        .await?;
                }
            }
            WsMessage::Ping(payload) => {
                socket.send(WsMessage::Pong(payload)).await?;
            }
            WsMessage::Pong(_) | WsMessage::Frame(_) => {}
            WsMessage::Close(close) => bail!("socket closed during handshake: {close:?}"),
            WsMessage::Text(_) => bail!("unexpected text WebSocket frame"),
        }
    }
    Ok(())
}

async fn reconnect(
    shared: &SharedState,
    spec: &EditorSpec,
    awareness: &mut Awareness,
    deadline: Instant,
) -> Result<(Socket, String)> {
    let mut attempt = 0_u32;
    let mut last_error = None;
    loop {
        if Instant::now() >= deadline {
            return match last_error {
                Some(error) => Err(error),
                None => bail!("reconnect deadline reached before the first attempt"),
            };
        }
        match open(shared, spec, awareness).await {
            Ok(opened) => return Ok(opened),
            Err(error) => {
                last_error = Some(error);
                attempt = attempt.saturating_add(1);
                let exponent = attempt.min(3);
                let delay = Duration::from_millis(100_u64 << exponent).min(Duration::from_secs(1));
                let remaining = deadline.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    return match last_error {
                        Some(error) => Err(error),
                        None => bail!("reconnect deadline reached"),
                    };
                }
                tokio::time::sleep(delay.min(remaining)).await;
            }
        }
    }
}
