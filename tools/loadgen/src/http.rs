use anyhow::{Context, Result, bail};
use serde_json::Value;
use std::fmt::Write as _;
use std::time::Duration;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
};

struct Target {
    authority: String,
    path: String,
}

fn parse_target(url: &str) -> Result<Target> {
    let rest = url
        .strip_prefix("http://")
        .ok_or_else(|| anyhow::anyhow!("unsupported URL {url}: only http:// is supported"))?;
    let (authority, path) = match rest.find('/') {
        Some(index) => (&rest[..index], &rest[index..]),
        None => (rest, "/"),
    };
    if authority.is_empty() {
        bail!("URL {url} has no host");
    }
    Ok(Target {
        authority: authority.to_owned(),
        path: path.to_owned(),
    })
}

pub(crate) async fn request_json(
    method: &str,
    url: &str,
    bearer: Option<&str>,
    body: Option<&Value>,
) -> Result<(u16, Value)> {
    let target = parse_target(url)?;
    let payload = match body {
        Some(value) => Some(serde_json::to_vec(value)?),
        None => None,
    };
    let mut request = format!(
        "{method} {} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\nAccept: application/json\r\n",
        target.path, target.authority
    );
    if let Some(token) = bearer {
        let _ = write!(request, "Authorization: Bearer {token}\r\n");
    }
    if let Some(bytes) = &payload {
        request.push_str("Content-Type: application/json\r\n");
        let _ = write!(request, "Content-Length: {}\r\n", bytes.len());
    }
    request.push_str("\r\n");
    let mut stream = TcpStream::connect(&target.authority)
        .await
        .with_context(|| format!("connect to {url}"))?;
    stream.write_all(request.as_bytes()).await?;
    if let Some(bytes) = payload {
        stream.write_all(&bytes).await?;
    }
    let mut raw = Vec::new();
    tokio::time::timeout(Duration::from_secs(15), stream.read_to_end(&mut raw))
        .await
        .with_context(|| format!("read response from {url}"))??;
    let (status, bytes) = parse_response(&raw)?;
    let value = match serde_json::from_slice(&bytes) {
        Ok(value) => value,
        Err(_) if bytes.is_empty() => Value::Null,
        Err(_) => Value::String(String::from_utf8_lossy(&bytes).into_owned()),
    };
    Ok((status, value))
}

fn parse_response(raw: &[u8]) -> Result<(u16, Vec<u8>)> {
    let split = raw
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .ok_or_else(|| anyhow::anyhow!("response has no header terminator"))?;
    let headers = String::from_utf8_lossy(&raw[..split]);
    let status = headers
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|value| value.parse::<u16>().ok())
        .ok_or_else(|| anyhow::anyhow!("response has no status code"))?;
    let chunked = headers.lines().skip(1).any(|line| {
        line.split_once(':').is_some_and(|(name, value)| {
            name.trim().eq_ignore_ascii_case("transfer-encoding")
                && value.to_ascii_lowercase().contains("chunked")
        })
    });
    let body = &raw[split + 4..];
    let bytes = if chunked {
        decode_chunked(body)?
    } else {
        body.to_vec()
    };
    Ok((status, bytes))
}

fn decode_chunked(mut body: &[u8]) -> Result<Vec<u8>> {
    let mut output = Vec::new();
    loop {
        let line_end = body
            .windows(2)
            .position(|window| window == b"\r\n")
            .ok_or_else(|| anyhow::anyhow!("truncated chunk header"))?;
        let line = String::from_utf8_lossy(&body[..line_end]);
        let size_text = line.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(size_text, 16)
            .with_context(|| format!("invalid chunk size {size_text:?}"))?;
        body = &body[line_end + 2..];
        if size == 0 {
            break;
        }
        if body.len() < size + 2 {
            bail!("truncated chunk body");
        }
        output.extend_from_slice(&body[..size]);
        body = &body[size + 2..];
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tokio::net::TcpListener;

    async fn read_request(stream: &mut TcpStream) -> Result<String> {
        let mut buffer = Vec::new();
        let mut chunk = [0_u8; 4096];
        loop {
            let read = stream.read(&mut chunk).await?;
            if read == 0 {
                break;
            }
            buffer.extend_from_slice(&chunk[..read]);
            if let Some(split) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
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

    async fn serve_once(response: &'static str) -> Result<(String, String)> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let task = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await?;
            let request = read_request(&mut stream).await?;
            stream.write_all(response.as_bytes()).await?;
            stream.shutdown().await?;
            Ok::<_, anyhow::Error>(request)
        });
        let url = format!("http://{addr}/path?q=1");
        let (status, value) =
            request_json("POST", &url, Some("tok"), Some(&json!({"a": 1}))).await?;
        let request = task.await??;
        assert_eq!(status, 201);
        assert_eq!(value["ok"], true);
        Ok((request, url))
    }

    #[test]
    fn parses_urls() -> Result<()> {
        let target = parse_target("http://localhost:8080/api/eval/session")?;
        assert_eq!(target.authority, "localhost:8080");
        assert_eq!(target.path, "/api/eval/session");
        let root = parse_target("http://localhost:8080")?;
        assert_eq!(root.path, "/");
        assert!(parse_target("https://example.test").is_err());
        assert!(parse_target("http:///path").is_err());
        Ok(())
    }

    #[test]
    fn parses_responses() -> Result<()> {
        let (status, body) = parse_response(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}")?;
        assert_eq!(status, 200);
        assert_eq!(body, b"{}");
        let chunked =
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n4\r\nWiki\r\n5;ext\r\npedia\r\n0\r\n\r\n";
        let (status, body) = parse_response(chunked)?;
        assert_eq!(status, 200);
        assert_eq!(body, b"Wikipedia");
        assert!(parse_response(b"no headers").is_err());
        assert!(parse_response(b"broken\r\n\r\n").is_err());
        assert!(decode_chunked(b"zz\r\n").is_err());
        assert!(decode_chunked(b"5\r\nabc").is_err());
        Ok(())
    }

    #[tokio::test]
    async fn posts_json_with_bearer() -> Result<()> {
        let response = "HTTP/1.1 201 Created\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{\"ok\":true}";
        let (request, _) = serve_once(response).await?;
        assert!(request.starts_with("POST /path?q=1 HTTP/1.1\r\n"));
        assert!(request.contains("Host: 127.0.0.1:"));
        assert!(request.contains("Authorization: Bearer tok\r\n"));
        assert!(request.contains("Content-Type: application/json\r\n"));
        assert!(request.contains("Content-Length: 7\r\n"));
        assert!(request.ends_with("{\"a\": 1}") || request.ends_with("{\"a\":1}"));
        Ok(())
    }

    #[tokio::test]
    async fn handles_string_bodies_and_chunked() -> Result<()> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let task = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await?;
            let _ = read_request(&mut stream).await?;
            let response =
                b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nhi\r\n0\r\n\r\n";
            stream.write_all(response).await?;
            stream.shutdown().await?;
            Ok::<_, anyhow::Error>(())
        });
        let (status, value) = request_json("GET", &format!("http://{addr}/x"), None, None).await?;
        task.await??;
        assert_eq!(status, 200);
        assert_eq!(value, json!("hi"));
        Ok(())
    }

    #[tokio::test]
    async fn connection_failure_is_an_error() {
        let result = request_json("GET", "http://127.0.0.1:1/x", None, None).await;
        assert!(result.is_err());
    }
}
