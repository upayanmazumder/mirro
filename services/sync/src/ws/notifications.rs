use super::{
    connection::reject,
    limits::{Limits, MAX_FRAME},
    protocol,
};
use crate::{fanout::NotificationSubscription, r#gen::errors};
use axum::extract::ws::{CloseFrame, Message, WebSocket};
use futures_util::{SinkExt, StreamExt};
use std::time::Duration;
use tokio::time::Instant;

pub(crate) async fn serve(mut socket: WebSocket, mut subscription: NotificationSubscription) {
    let mut limits = Limits::default();
    let mut last_pong = Instant::now();
    let mut ping = tokio::time::interval_at(
        Instant::now() + Duration::from_secs(30),
        Duration::from_secs(30),
    );
    loop {
        tokio::select! {
            incoming = socket.next() => match incoming {
                Some(Ok(message)) => {
                    let len = match &message {
                        Message::Binary(values) | Message::Ping(values) | Message::Pong(values) => values.len(),
                        Message::Text(text) => text.len(),
                        Message::Close(_) => 0,
                    };
                    if let Err(error) = limits.frame(len) {
                        reject(socket, error).await;
                        break;
                    }
                    match message {
                        Message::Pong(_) => last_pong = Instant::now(),
                        Message::Ping(bytes) => {
                            if socket.send(Message::Pong(bytes)).await.is_err() {
                                break;
                            }
                        }
                        Message::Close(_) => break,
                        Message::Binary(_) | Message::Text(_) => {
                            reject(socket, errors::VALIDATION_ERROR).await;
                            break;
                        }
                    }
                }
                Some(Err(_)) | None => break,
            },
            payload = subscription.recv() => if let Some(payload) = payload {
                if socket
                    .send(Message::Binary(protocol::event(&payload).into()))
                    .await
                    .is_err()
                {
                    break;
                }
            } else {
                let _ = socket
                    .send(Message::Close(Some(CloseFrame {
                        code: 1012,
                        reason: "Service restart".into(),
                    })))
                    .await;
                break;
            },
            () = tokio::time::sleep_until(last_pong + Duration::from_secs(75)) => {
                let _ = socket.close().await;
                break;
            }
            _ = ping.tick() => {
                if socket.send(Message::Ping(Vec::new().into())).await.is_err() {
                    break;
                }
            }
        }
    }
}

pub(crate) fn max_message_size() -> usize {
    MAX_FRAME
}
