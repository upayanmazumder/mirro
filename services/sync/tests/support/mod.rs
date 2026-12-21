#![allow(
    dead_code,
    reason = "Each integration test binary uses a different subset of these shared helpers"
)]

use anyhow::{Context, Result};
use futures_util::{SinkExt, StreamExt};
use mirro_sync::{config::Config, server};
use serde_json::json;
use sqlx::PgPool;
use std::{collections::HashMap, net::SocketAddr, time::Duration};
use testcontainers_modules::{
    postgres::Postgres,
    testcontainers::{ContainerAsync, ImageExt, runners::AsyncRunner},
    valkey::{VALKEY_PORT, Valkey},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream,
    tungstenite::{Message, client::IntoClientRequest, http::HeaderValue},
};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;
use yrs::{
    Doc, Map, MapPrelim, ReadTxn, StateVector, Transact,
    sync::protocol::{Message as YMessage, SyncMessage},
    updates::encoder::Encode,
};
pub const SECRET: &str = "test-ticket-secret-with-at-least-32-bytes";
pub type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

pub struct Database {
    pub pool: PgPool,
    pub url: String,
    pub valkey_url: String,
    pub board: Uuid,
    pub user: Uuid,
    _container: ContainerAsync<Postgres>,
    _valkey: ContainerAsync<Valkey>,
}
impl Database {
    pub async fn new() -> Result<Self> {
        let container = Postgres::default().with_tag("18.7-alpine").start().await?;
        let url = format!(
            "postgres://postgres:postgres@{}:{}/postgres",
            container.get_host().await?,
            container.get_host_port_ipv4(5432).await?
        );
        let valkey = Valkey::default().with_tag("8.1.13-alpine").start().await?;
        let valkey_url = format!(
            "redis://{}:{}",
            valkey.get_host().await?,
            valkey.get_host_port_ipv4(VALKEY_PORT).await?
        );
        let pool = PgPool::connect(&url).await?;
        let dir = std::env::var_os("MIRRO_TEST_MIGRATIONS_DIR").map_or_else(
            || std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../api/migrations"),
            std::path::PathBuf::from,
        );
        let mut files = std::fs::read_dir(dir)?.collect::<std::io::Result<Vec<_>>>()?;
        files.sort_by_key(std::fs::DirEntry::file_name);
        for file in files {
            if file.path().extension().is_some_and(|v| v == "sql") {
                let sql = std::fs::read_to_string(file.path())?;
                sqlx::raw_sql(sqlx::AssertSqlSafe(
                    sql.split("-- +goose Down").next().context("migration up")?,
                ))
                .execute(&pool)
                .await?;
            }
        }
        let user = Uuid::new_v4();
        let workspace = Uuid::new_v4();
        let board = Uuid::new_v4();
        sqlx::query("INSERT INTO users(id,email,name) VALUES($1,'test@example.test','Test')")
            .bind(user)
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO workspaces(id,name,created_by) VALUES($1,'Test',$2)")
            .bind(workspace)
            .bind(user)
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO boards(id,workspace_id,name,created_by) VALUES($1,$2,'Test',$3)")
            .bind(board)
            .bind(workspace)
            .bind(user)
            .execute(&pool)
            .await?;
        Ok(Self {
            pool,
            url,
            valkey_url,
            board,
            user,
            _container: container,
            _valkey: valkey,
        })
    }
}
pub struct Service {
    pub ws: SocketAddr,
    pub grpc: SocketAddr,
    pub metrics: SocketAddr,
    stop: CancellationToken,
    task: tokio::task::JoinHandle<Result<()>>,
}
fn free_addr() -> Result<SocketAddr> {
    Ok(std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?)
}
impl Service {
    pub async fn start(db: &Database, instance: &str) -> Result<Self> {
        Self::start_with_valkey(db, instance, &db.valkey_url).await
    }
    pub async fn start_with_valkey(
        db: &Database,
        instance: &str,
        valkey_url: &str,
    ) -> Result<Self> {
        let ws = free_addr()?;
        let grpc = free_addr()?;
        let metrics = free_addr()?;
        let values: HashMap<_, _> = [
            ("MIRRO_DATABASE_URL", db.url.clone()),
            ("MIRRO_VALKEY_URL", valkey_url.to_owned()),
            ("MIRRO_REALTIME_TICKET_SECRET", SECRET.into()),
            ("MIRRO_ALLOWED_ORIGINS", "http://localhost:5173".into()),
            ("MIRRO_INSTANCE_ID", instance.into()),
            ("MIRRO_WS_ADDR", ws.to_string()),
            ("MIRRO_GRPC_ADDR", grpc.to_string()),
            ("MIRRO_METRICS_ADDR", metrics.to_string()),
        ]
        .into_iter()
        .map(|(k, v)| (k.into(), v))
        .collect();
        let config = Config::from_values(&values)?;
        let stop = CancellationToken::new();
        let task = tokio::spawn(server::run(config, stop.clone()));
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                if let Ok(mut stream) = TcpStream::connect(ws).await {
                    stream.shutdown().await?;
                    return Ok::<_, anyhow::Error>(());
                }
                tokio::task::yield_now().await;
            }
        })
        .await??;
        Ok(Self {
            ws,
            grpc,
            metrics,
            stop,
            task,
        })
    }
    pub async fn stop(self) -> Result<()> {
        self.stop.cancel();
        tokio::time::timeout(Duration::from_secs(3), self.task).await???;
        Ok(())
    }
    pub async fn rpc<Req, Res>(&self, path: &'static str, input: Req) -> Result<Res, tonic::Status>
    where
        Req: prost::Message + Default + Send + Sync + 'static,
        Res: prost::Message + Default + Send + Sync + 'static,
    {
        let channel = tonic::transport::Endpoint::from_shared(format!("http://{}", self.grpc))
            .map_err(|e| tonic::Status::internal(e.to_string()))?
            .connect()
            .await
            .map_err(|e| tonic::Status::unavailable(e.to_string()))?;
        let mut client = tonic::client::Grpc::new(channel);
        client
            .ready()
            .await
            .map_err(|e| tonic::Status::unavailable(e.to_string()))?;
        Ok(client
            .unary(
                tonic::Request::new(input),
                tonic::codegen::http::uri::PathAndQuery::from_static(path),
                tonic_prost::ProstCodec::default(),
            )
            .await?
            .into_inner())
    }
    pub async fn connect(&self, board: Uuid, user: Uuid, edit: bool) -> Result<Socket> {
        let caps = if edit {
            vec!["board.read", "board.edit"]
        } else {
            vec!["board.read"]
        };
        let exp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_secs()
            + 60;
        let token = jsonwebtoken::encode(
            &jsonwebtoken::Header::default(),
            &json!({"sub":user,"sid":Uuid::new_v4(),"bid":board,"caps":caps,"name":"Test","color":"#3355ff","scope":"board","exp":exp,"jti":Uuid::new_v4()}),
            &jsonwebtoken::EncodingKey::from_secret(SECRET.as_bytes())?,
        )?;
        self.connect_token(board, &token, "http://localhost:5173")
            .await
    }
    pub async fn connect_token(&self, board: Uuid, token: &str, origin: &str) -> Result<Socket> {
        let mut request =
            format!("ws://{}/v1/boards/{board}?ticket={token}", self.ws).into_client_request()?;
        request
            .headers_mut()
            .insert("origin", HeaderValue::from_str(origin)?);
        Ok(tokio_tungstenite::connect_async(request).await?.0)
    }
    pub async fn connect_notifications(&self, user: Uuid) -> Result<Socket> {
        let exp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_secs()
            + 60;
        let token = jsonwebtoken::encode(
            &jsonwebtoken::Header::default(),
            &json!({"sub":user,"sid":Uuid::new_v4(),"bid":null,"caps":[],"name":"Test","color":"#3355ff","scope":"notifications","exp":exp,"jti":Uuid::new_v4()}),
            &jsonwebtoken::EncodingKey::from_secret(SECRET.as_bytes())?,
        )?;
        let mut request =
            format!("ws://{}/v1/notifications?ticket={token}", self.ws).into_client_request()?;
        request
            .headers_mut()
            .insert("origin", HeaderValue::from_str("http://localhost:5173")?);
        Ok(tokio_tungstenite::connect_async(request).await?.0)
    }
    pub async fn http(&self, addr: SocketAddr, path: &str) -> Result<String> {
        let mut stream = TcpStream::connect(addr).await?;
        stream
            .write_all(
                format!("GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
                    .as_bytes(),
            )
            .await?;
        let mut bytes = Vec::new();
        stream.read_to_end(&mut bytes).await?;
        Ok(String::from_utf8(bytes)?)
    }
}
pub async fn next(socket: &mut Socket) -> Result<Message> {
    Ok(tokio::time::timeout(Duration::from_secs(3), socket.next())
        .await?
        .context("socket closed")??)
}
pub async fn send(socket: &mut Socket, message: YMessage) -> Result<()> {
    socket
        .send(Message::Binary(message.encode_v1().into()))
        .await?;
    Ok(())
}
pub fn object(doc: &Doc, id: &str, text: &str) -> Vec<u8> {
    let map = doc.get_or_insert_map("objects");
    let mut txn = doc.transact_mut();
    let object = map.insert(&mut txn, id, MapPrelim::default());
    for (key, value) in [
        ("id", id),
        ("type", "sticky"),
        ("z", "a0"),
        ("createdBy", "test"),
    ] {
        object.insert(&mut txn, key, value);
    }
    object.insert(&mut txn, "text", yrs::TextPrelim::new(text));
    for key in ["x", "y", "w", "h", "createdAt", "updatedAt"] {
        object.insert(&mut txn, key, 42);
    }
    txn.encode_update_v1()
}
pub async fn sync_state(socket: &mut Socket) -> Result<Doc> {
    use yrs::{
        Update, encoding::read::Cursor, sync::protocol::MessageReader, updates::decoder::Decode,
        updates::decoder::DecoderV1,
    };
    send(
        socket,
        YMessage::Sync(SyncMessage::SyncStep1(StateVector::default())),
    )
    .await?;
    let doc = Doc::new();
    loop {
        if let Message::Binary(bytes) = next(socket).await? {
            let mut decoder = DecoderV1::new(Cursor::new(&bytes));
            for message in MessageReader::new(&mut decoder) {
                if let YMessage::Sync(SyncMessage::SyncStep2(data)) = message? {
                    doc.transact_mut().apply_update(Update::decode_v1(&data)?)?;
                    return Ok(doc);
                }
            }
        }
    }
}
pub fn value(doc: &Doc) -> serde_json::Value {
    use yrs::types::ToJson;
    doc.transact().get_map("objects").map_or_else(
        || json!({}),
        |map| serde_json::to_value(map.to_json(&doc.transact())).unwrap_or_default(),
    )
}
