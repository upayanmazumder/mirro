use super::{
    limits::{Limits, MAX_FRAME},
    protocol,
};
use crate::{
    board::{
        actor::{MAX_QUEUED_BYTES, MAX_QUEUED_MESSAGES, Output, outbox},
        registry::BoardHandle,
    },
    r#gen::errors::{self, ErrorInfo},
    ticket::Claims,
};
use axum::extract::ws::{CloseFrame, Message, WebSocket};
use futures_util::{SinkExt, StreamExt};
use std::time::Duration;
use tokio::time::Instant;
use uuid::Uuid;

pub(crate) async fn reject(mut socket: WebSocket, error: ErrorInfo) {
    let _ = socket
        .send(Message::Close(Some(CloseFrame {
            code: error.ws_close.unwrap_or(1011),
            reason: error.code.into(),
        })))
        .await;
}
/// Longest time one socket stays open. Each new ticket re-checks the session and the membership,
/// so this bounds how long a change that no event announced can go unnoticed.
pub(crate) const MAX_LIFETIME: Duration = Duration::from_mins(15);
/// Close code that tells the client to fetch a new ticket and reconnect at once.
pub(crate) const RENEW_CLOSE_CODE: u16 = 4410;
const RENEW_CLOSE_REASON: &str = "ticket_renewal";
/// How long one write may block before the client is treated as gone.
const SEND_TIMEOUT: Duration = Duration::from_secs(10);

/// Writes one message, giving up when the peer stops reading. Returns false when the socket is unusable.
async fn send_within<S: futures_util::Sink<Message> + Unpin>(
    sink: &mut S,
    message: Message,
    limit: Duration,
) -> bool {
    matches!(
        tokio::time::timeout(limit, sink.send(message)).await,
        Ok(Ok(()))
    )
}
pub(crate) async fn serve(mut socket: WebSocket, board: BoardHandle, claims: Claims) {
    let id = Uuid::new_v4();
    let (output, mut receive) = outbox(MAX_QUEUED_MESSAGES, MAX_QUEUED_BYTES);
    if let Err(error) = board.join(id, claims, output).await {
        reject(socket, error.catalog()).await;
        return;
    }
    let mut limits = Limits::default();
    let mut last_pong = Instant::now();
    let mut ping = tokio::time::interval_at(
        Instant::now() + Duration::from_secs(30),
        Duration::from_secs(30),
    );
    let lifetime = tokio::time::sleep(MAX_LIFETIME);
    tokio::pin!(lifetime);
    loop {
        tokio::select! {
            incoming=socket.next()=>{
                match incoming {
                    Some(Ok(message))=>{
                        let len=match &message {Message::Binary(v)|Message::Ping(v)|Message::Pong(v)=>v.len(),Message::Text(v)=>v.len(),Message::Close(_)=>0};
                        if let Err(error)=limits.frame(len) {reject(socket,error).await; break;}
                        match message {
                            Message::Binary(bytes)=>match protocol::decode(&bytes) {
                                Ok(messages)=>if board.frame(id,messages).await.is_err() {break;},
                                Err(error)=>{tracing::debug!(%error,"invalid protocol frame");reject(socket,errors::VALIDATION_ERROR).await;break;}
                            },
                            Message::Pong(_)=>last_pong=Instant::now(),
                            Message::Ping(bytes)=>if !send_within(&mut socket,Message::Pong(bytes),SEND_TIMEOUT).await {break;},
                            Message::Close(_)=>break,
                            Message::Text(_)=>{reject(socket,errors::VALIDATION_ERROR).await;break;}
                        }
                    }
                    Some(Err(error))=>{
                        if error.to_string().contains("capacity") || error.to_string().contains("Space limit") {reject(socket,errors::FRAME_TOO_LARGE).await;}
                        break;
                    }
                    None=>break,
                }
            }
            outgoing=receive.recv()=>match outgoing {
                Some(Output::Binary(bytes))=>if !send_within(&mut socket,Message::Binary(bytes),SEND_TIMEOUT).await {break;},
                Some(Output::Close(code,reason))=>{let _=send_within(&mut socket,Message::Close(Some(CloseFrame {code,reason:reason.into()})),SEND_TIMEOUT).await;break;}
                None=>break,
            },
            ()=&mut lifetime=>{
                let _=send_within(&mut socket,Message::Close(Some(CloseFrame {code:RENEW_CLOSE_CODE,reason:RENEW_CLOSE_REASON.into()})),SEND_TIMEOUT).await;
                break;
            }
            ()=tokio::time::sleep_until(last_pong+Duration::from_secs(75))=>{
                let _=socket.close().await;break;
            }
            _=ping.tick()=>{
                if !send_within(&mut socket,Message::Ping(Vec::new().into()),SEND_TIMEOUT).await {break;}
            }
        }
    }
    board.leave(id).await;
}
pub(crate) fn max_message_size() -> usize {
    MAX_FRAME
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        pin::Pin,
        task::{Context, Poll},
    };

    struct Stalled;
    impl futures_util::Sink<Message> for Stalled {
        type Error = ();
        fn poll_ready(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Result<(), ()>> {
            Poll::Pending
        }
        fn start_send(self: Pin<&mut Self>, _: Message) -> Result<(), ()> {
            Ok(())
        }
        fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Result<(), ()>> {
            Poll::Pending
        }
        fn poll_close(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Result<(), ()>> {
            Poll::Pending
        }
    }

    #[tokio::test(start_paused = true)]
    async fn write_to_a_peer_that_stopped_reading_times_out() {
        let sent = send_within(&mut Stalled, Message::Binary(vec![1].into()), SEND_TIMEOUT).await;
        assert!(!sent);
    }
    #[tokio::test]
    async fn write_to_a_reading_peer_succeeds() {
        let mut sink = futures_util::sink::drain();
        assert!(send_within(&mut sink, Message::Binary(vec![1].into()), SEND_TIMEOUT).await);
    }
}
