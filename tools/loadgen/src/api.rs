use crate::http;
use anyhow::{Context, Result, bail};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct EvalSession {
    pub(crate) board_id: String,
    pub(crate) owner_token: String,
    pub(crate) editor_token: String,
}

#[derive(Debug, Deserialize)]
struct TicketResponse {
    ticket: String,
}

#[derive(Debug, Deserialize)]
struct BoardResponse {
    workspace_id: String,
    id: String,
}

fn join(base: &str, path: &str) -> String {
    format!("{}{}", base.trim_end_matches('/'), path)
}

fn expect(status: u16, expected: u16, url: &str, body: &Value) -> Result<()> {
    if status != expected {
        bail!("{url} returned {status}, expected {expected}: {body}");
    }
    Ok(())
}

pub(crate) async fn create_eval_session(api_url: &str) -> Result<EvalSession> {
    let url = join(api_url, "/api/eval/session");
    let (status, body) = http::request_json("POST", &url, None, None).await?;
    expect(status, 201, &url, &body)?;
    serde_json::from_value(body).context("decode eval session")
}

pub(crate) async fn board_workspace(api_url: &str, token: &str, board_id: &str) -> Result<String> {
    let url = join(api_url, &format!("/api/boards/{board_id}"));
    let (status, body) = http::request_json("GET", &url, Some(token), None).await?;
    expect(status, 200, &url, &body)?;
    let board: BoardResponse = serde_json::from_value(body).context("decode board")?;
    Ok(board.workspace_id)
}

pub(crate) async fn create_board(
    api_url: &str,
    token: &str,
    workspace_id: &str,
    name: &str,
) -> Result<String> {
    let url = join(api_url, &format!("/api/workspaces/{workspace_id}/boards"));
    let (status, body) =
        http::request_json("POST", &url, Some(token), Some(&json!({"name": name}))).await?;
    expect(status, 201, &url, &body)?;
    let board: BoardResponse = serde_json::from_value(body).context("decode created board")?;
    Ok(board.id)
}

pub(crate) async fn fetch_ticket(api_url: &str, token: &str, board_id: &str) -> Result<String> {
    let url = join(api_url, &format!("/api/boards/{board_id}/realtime-tickets"));
    let (status, body) = http::request_json("POST", &url, Some(token), None).await?;
    expect(status, 200, &url, &body)?;
    let ticket: TicketResponse = serde_json::from_value(body).context("decode realtime ticket")?;
    Ok(ticket.ticket)
}

pub(crate) fn jwt_subject(ticket: &str) -> Result<String> {
    let payload = ticket
        .split('.')
        .nth(1)
        .ok_or_else(|| anyhow::anyhow!("ticket is not a JWT"))?;
    let decoded = URL_SAFE_NO_PAD
        .decode(payload)
        .context("decode ticket payload")?;
    let claims: Value = serde_json::from_slice(&decoded).context("parse ticket payload")?;
    claims
        .get("sub")
        .and_then(Value::as_str)
        .filter(|sub| !sub.is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| anyhow::anyhow!("ticket has no subject"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
    };

    async fn respond_once(status: &'static str, body: &'static str) -> Result<String> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let task = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await?;
            let mut buffer = [0_u8; 4096];
            let read = stream.read(&mut buffer).await?;
            let request = String::from_utf8_lossy(&buffer[..read]).into_owned();
            let response = format!(
                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{body}"
            );
            stream.write_all(response.as_bytes()).await?;
            stream.shutdown().await?;
            Ok::<_, anyhow::Error>(request)
        });
        let url = format!("http://{addr}");
        let result = create_eval_session(&url).await;
        let request = task.await??;
        match result {
            Ok(session) => {
                assert_eq!(session.board_id, "b1");
                assert_eq!(session.owner_token, "owner");
            }
            Err(error) => assert!(error.to_string().contains("expected 201")),
        }
        Ok(request)
    }

    #[tokio::test]
    async fn creates_eval_sessions() -> Result<()> {
        let request = respond_once(
            "201 Created",
            r#"{"board_id":"b1","owner_token":"owner","editor_token":"editor"}"#,
        )
        .await?;
        assert!(request.starts_with("POST /api/eval/session HTTP/1.1"));
        let failed = respond_once("429 Too Many Requests", r#"{"error":{}}"#).await?;
        assert!(failed.starts_with("POST /api/eval/session"));
        Ok(())
    }

    #[tokio::test]
    async fn reads_board_and_ticket() -> Result<()> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let task = tokio::spawn(async move {
            let mut replies = vec![
                r#"{"workspace_id":"w1","id":"b1"}"#.to_owned(),
                r#"{"ticket":"a.b.c"}"#.to_owned(),
            ];
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().await?;
                let mut buffer = [0_u8; 4096];
                let _ = stream.read(&mut buffer).await?;
                let body = replies.remove(0);
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{body}"
                );
                stream.write_all(response.as_bytes()).await?;
                stream.shutdown().await?;
            }
            Ok::<_, anyhow::Error>(())
        });
        let base = format!("http://{addr}");
        assert_eq!(board_workspace(&base, "tok", "b1").await?, "w1");
        assert_eq!(fetch_ticket(&base, "tok", "b1").await?, "a.b.c");
        task.await??;
        Ok(())
    }

    #[tokio::test]
    async fn rejects_bad_status() -> Result<()> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let task = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await?;
            let mut buffer = [0_u8; 4096];
            let _ = stream.read(&mut buffer).await?;
            stream
                .write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n{}")
                .await?;
            stream.shutdown().await?;
            Ok::<_, anyhow::Error>(())
        });
        let base = format!("http://{addr}");
        assert!(create_board(&base, "tok", "w1", "Board").await.is_err());
        task.await??;
        Ok(())
    }

    #[test]
    fn decodes_jwt_subject() -> Result<()> {
        let claims = URL_SAFE_NO_PAD.encode(br#"{"sub":"user-1"}"#);
        assert_eq!(jwt_subject(&format!("header.{claims}.sig"))?, "user-1");
        assert!(jwt_subject("one").is_err());
        assert!(jwt_subject("a.%%%.c").is_err());
        let missing = URL_SAFE_NO_PAD.encode(br#"{"sid":"x"}"#);
        assert!(jwt_subject(&format!("a.{missing}.c")).is_err());
        let empty = URL_SAFE_NO_PAD.encode(br#"{"sub":""}"#);
        assert!(jwt_subject(&format!("a.{empty}.c")).is_err());
        Ok(())
    }
}
