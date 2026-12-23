#![allow(
    dead_code,
    reason = "Each integration test binary uses a different subset of these shared helpers"
)]

use anyhow::{Context, Result};
use futures_util::{SinkExt, StreamExt};
use mirro_sync::{config::Config, server};
use serde_json::json;
use sqlx::{Connection, PgConnection, PgPool};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};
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
    _containers: Option<Containers>,
}

type Containers = (ContainerAsync<Postgres>, ContainerAsync<Valkey>);

/// Where a test finds Postgres and Valkey.
struct Infra {
    /// The `postgres` database, which test databases are created from.
    admin_url: String,
    valkey_url: String,
    containers: Option<Containers>,
}

const TEMPLATE: &str = "mirro_template";
// One session lock orders template creation and cloning across test processes.
const TEMPLATE_LOCK: i64 = 7_204_221;
static SERIAL: AtomicU64 = AtomicU64::new(0);

impl Infra {
    /// Uses the pair that `scripts/with-test-infra.sh` shares between test binaries.
    /// Without it, the test starts containers that stop when it ends.
    async fn find() -> Result<Self> {
        if let (Ok(admin_url), Ok(valkey_url)) = (
            std::env::var("MIRRO_TEST_POSTGRES_URL"),
            std::env::var("MIRRO_TEST_VALKEY_URL"),
        ) {
            return Ok(Self {
                admin_url,
                valkey_url,
                containers: None,
            });
        }
        let postgres = Postgres::default()
            .with_tag("18.7-alpine")
            // Test data is disposable, so skip the durability work.
            .with_cmd([
                "postgres",
                "-c",
                "fsync=off",
                "-c",
                "synchronous_commit=off",
                "-c",
                "full_page_writes=off",
            ])
            .start()
            .await?;
        let admin_url = format!(
            "postgres://postgres:postgres@{}:{}/postgres",
            postgres.get_host().await?,
            postgres.get_host_port_ipv4(5432).await?
        );
        let valkey = Valkey::default().with_tag("8.1.13-alpine").start().await?;
        let valkey_url = format!(
            "redis://{}:{}",
            valkey.get_host().await?,
            valkey.get_host_port_ipv4(VALKEY_PORT).await?
        );
        Ok(Self {
            admin_url,
            valkey_url,
            containers: Some((postgres, valkey)),
        })
    }
}

/// Replaces the database name in a Postgres URL, keeping its query.
fn with_database(url: &str, name: &str) -> Result<String> {
    let (head, query) = url
        .split_once('?')
        .map_or((url, None), |(h, q)| (h, Some(q)));
    let (server, _) = head.rsplit_once('/').context("database url has no path")?;
    Ok(query.map_or_else(
        || format!("{server}/{name}"),
        |query| format!("{server}/{name}?{query}"),
    ))
}

/// Migrates the template when no process has yet, then clones it. The lock keeps another
/// process from cloning a template that is half migrated.
async fn clone_template(admin_url: &str, name: &str) -> Result<()> {
    let mut admin = PgConnection::connect(admin_url).await?;
    sqlx::query("SELECT pg_advisory_lock($1)")
        .bind(TEMPLATE_LOCK)
        .execute(&mut admin)
        .await?;
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)")
            .bind(TEMPLATE)
            .fetch_one(&mut admin)
            .await?;
    if !exists {
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!("CREATE DATABASE {TEMPLATE}")))
            .execute(&mut admin)
            .await?;
        migrate(&with_database(admin_url, TEMPLATE)?).await?;
        // Postgres refuses to clone a database that still has a session.
        while sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM pg_stat_activity WHERE datname = $1",
        )
        .bind(TEMPLATE)
        .fetch_one(&mut admin)
        .await?
            > 0
        {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "CREATE DATABASE {name} TEMPLATE {TEMPLATE}"
    )))
    .execute(&mut admin)
    .await?;
    admin.close().await?;
    Ok(())
}

async fn migrate(url: &str) -> Result<()> {
    let pool = PgPool::connect(url).await?;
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
    pool.close().await;
    Ok(())
}

impl Database {
    pub async fn new() -> Result<Self> {
        let infra = Infra::find().await?;
        let name = format!(
            "t_{}_{}",
            std::process::id(),
            SERIAL.fetch_add(1, Ordering::Relaxed)
        );
        clone_template(&infra.admin_url, &name).await?;
        let url = with_database(&infra.admin_url, &name)?;
        let pool = PgPool::connect(&url).await?;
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
            valkey_url: infra.valkey_url,
            board,
            user,
            _containers: infra.containers,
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
