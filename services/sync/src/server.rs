//! HTTP, WebSocket, metrics, and internal gRPC listeners.
use crate::{
    board::registry::Registry,
    config::Config,
    fanout::{Fanout, ValkeyFanout},
    r#gen::{errors, sync::board_sync_server::BoardSyncServer},
    grpc,
    metrics::Metrics,
    persist::store::PostgresStore,
    ticket,
    ws::{connection, notifications},
};
use axum::{
    Router,
    extract::{Path, Query, State, WebSocketUpgrade},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
};
use serde::Deserialize;
use std::{sync::Arc, time::Duration};
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[derive(Clone)]
struct App {
    config: Arc<Config>,
    registry: Arc<Registry>,
    metrics: Arc<Metrics>,
}
#[derive(Deserialize)]
struct TicketQuery {
    ticket: Option<String>,
}
async fn upgrade(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(query): Query<TicketQuery>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    if !headers
        .get("origin")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| app.config.allows_origin(v))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let auth = Uuid::parse_str(&id).ok().and_then(|board| {
        query
            .ticket
            .as_deref()
            .and_then(|token| ticket::verify(&app.config, token, board).ok())
            .map(|claims| (board, claims))
    });
    ws.max_message_size(connection::max_message_size())
        .max_frame_size(connection::max_message_size())
        .on_upgrade(move |socket| async move {
            match auth {
                Some((board, claims)) => match app.registry.get(board).await {
                    Ok(handle) => connection::serve(socket, handle, claims).await,
                    Err(error) => connection::reject(socket, error.catalog()).await,
                },
                None => connection::reject(socket, errors::UNAUTHENTICATED).await,
            }
        })
}
async fn upgrade_notifications(
    State(app): State<App>,
    Query(query): Query<TicketQuery>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    if !headers
        .get("origin")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| app.config.allows_origin(v))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let user = query
        .ticket
        .as_deref()
        .and_then(|token| ticket::verify_notifications(&app.config, token).ok())
        .and_then(|claims| Uuid::parse_str(&claims.sub).ok());
    ws.max_message_size(notifications::max_message_size())
        .max_frame_size(notifications::max_message_size())
        .on_upgrade(move |socket| async move {
            match user {
                Some(user) => match app.registry.subscribe_notifications(user).await {
                    Ok(subscription) => notifications::serve(socket, subscription).await,
                    Err(error) => {
                        tracing::warn!(%error, "notification subscription failed");
                        connection::reject(socket, errors::INTERNAL_ERROR).await;
                    }
                },
                None => connection::reject(socket, errors::UNAUTHENTICATED).await,
            }
        })
}
async fn ready(State(app): State<App>) -> StatusCode {
    if app.registry.ready().await {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    }
}
async fn scrape_metrics(State(app): State<App>) -> Response {
    match app.metrics.encode() {
        Ok(body) => ([("content-type", "text/plain; version=0.0.4")], body).into_response(),
        Err(error) => {
            tracing::error!(%error,"metric encoding failed");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
    }
}
/// Serve until cancellation or a listener failure, then flush every loaded actor.
///
/// # Errors
/// Returns database, listener, or shutdown-timeout failures.
pub async fn run(config: Config, shutdown: CancellationToken) -> anyhow::Result<()> {
    let metrics = Arc::new(Metrics::new()?);
    let store = Arc::new(PostgresStore::connect(&config.database_url, metrics.clone()).await?);
    let fanout: Arc<dyn Fanout> = ValkeyFanout::connect(&config.valkey_url, &config.instance)?;
    let registry = Arc::new(Registry::new(
        store,
        fanout,
        metrics.clone(),
        config.instance.clone(),
    ));
    let ws = TcpListener::bind(config.ws_addr).await?;
    let metric_listener = TcpListener::bind(config.metrics_addr).await?;
    let grpc_addr = config.grpc_addr;
    let app = App {
        config: Arc::new(config),
        registry: registry.clone(),
        metrics,
    };
    let http = Router::new()
        .route("/v1/boards/{id}", get(upgrade))
        .route("/v1/notifications", get(upgrade_notifications))
        .route("/health/live", get(|| async { StatusCode::OK }))
        .route("/health/ready", get(ready))
        .with_state(app.clone());
    let metric_app = Router::new()
        .route("/metrics", get(scrape_metrics))
        .with_state(app);
    let stop = CancellationToken::new();
    let mut tasks = tokio::task::JoinSet::new();
    tasks.spawn(
        axum::serve(ws, http)
            .with_graceful_shutdown(stop.clone().cancelled_owned())
            .into_future(),
    );
    tasks.spawn(
        axum::serve(metric_listener, metric_app)
            .with_graceful_shutdown(stop.clone().cancelled_owned())
            .into_future(),
    );
    let service = BoardSyncServer::new(grpc::Service {
        registry: registry.clone(),
    })
    .max_encoding_message_size(32 * 1024 * 1024);
    let (reporter, health) = tonic_health::server::health_reporter();
    reporter
        .set_serving::<BoardSyncServer<grpc::Service>>()
        .await;
    let health_stop = stop.clone();
    let health_registry = registry.clone();
    tasks.spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(2));
        loop {
            tokio::select! {
                () = health_stop.cancelled() => return Ok::<(), std::io::Error>(()),
                _ = interval.tick() => {
                    let status = if health_registry.ready().await {
                        tonic_health::ServingStatus::Serving
                    } else {
                        tonic_health::ServingStatus::NotServing
                    };
                    reporter.set_service_status("mirro.sync.v1.BoardSync", status).await;
                    reporter.set_service_status("", status).await;
                }
            }
        }
    });
    let grpc_stop = stop.clone();
    tasks.spawn(async move {
        tonic::transport::Server::builder()
            .add_service(health)
            .add_service(service)
            .serve_with_shutdown(grpc_addr, grpc_stop.cancelled_owned())
            .await
            .map_err(std::io::Error::other)
    });
    let failure =
        tokio::select! {()=shutdown.cancelled()=>None,result=tasks.join_next()=>Some(result)};
    let drained = tokio::time::timeout(Duration::from_secs(20), async {
        registry.shutdown().await;
        stop.cancel();
        while let Some(result) = tasks.join_next().await {
            result??;
        }
        Ok::<(), anyhow::Error>(())
    })
    .await;
    stop.cancel();
    drained??;
    if let Some(Some(result)) = failure {
        result??;
        anyhow::bail!("listener stopped unexpectedly");
    }
    Ok(())
}
