use super::{
    limits::{Limits, MAX_FRAME},
    protocol,
};
use crate::{
    board::{actor::Output, registry::BoardHandle},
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
pub(crate) async fn serve(mut socket: WebSocket, board: BoardHandle, claims: Claims) {
    let id = Uuid::new_v4();
    let (output, mut receive) = tokio::sync::mpsc::channel(256);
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
                            Message::Ping(bytes)=>if socket.send(Message::Pong(bytes)).await.is_err() {break;},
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
                Some(Output::Binary(bytes))=>if socket.send(Message::Binary(bytes)).await.is_err() {break;},
                Some(Output::Close(code,reason))=>{let _=socket.send(Message::Close(Some(CloseFrame {code,reason:reason.into()}))).await;break;}
                None=>break,
            },
            ()=tokio::time::sleep_until(last_pong+Duration::from_secs(75))=>{
                let _=socket.close().await;break;
            }
            _=ping.tick()=>{
                if socket.send(Message::Ping(Vec::new().into())).await.is_err() {break;}
            }
        }
    }
    board.leave(id).await;
}
pub(crate) fn max_message_size() -> usize {
    MAX_FRAME
}
