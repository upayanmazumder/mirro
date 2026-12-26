from __future__ import annotations

import asyncio
import signal
from collections.abc import Mapping
from typing import Any

import structlog
from valkey.asyncio import Valkey

from mirro_worker.clients.board_sync import BoardSync, GrpcBoardSync
from mirro_worker.clients.internal_api import HttpInternalApi, InternalApi
from mirro_worker.clients.transcription import WhisperTranscriber
from mirro_worker.config import PROVIDER_OPENAI_COMPATIBLE, Config, ConfigError
from mirro_worker.features import build_features
from mirro_worker.features.base import Feature
from mirro_worker.features.cluster import FastembedEmbedder
from mirro_worker.health import health_handler, metrics_handler
from mirro_worker.http_server import HttpServer
from mirro_worker.llm.agents import AgentRunner, build_agent_set
from mirro_worker.llm.providers import build_model
from mirro_worker.log import configure_logging
from mirro_worker.queue.consumer import (
    STREAM_SPECS,
    StreamBackend,
    StreamConsumer,
    ValkeyBackend,
)
from mirro_worker.queue.runner import JobRunner

SHUTDOWN_GRACE_SECONDS = 20.0
VALKEY_CONNECT_TIMEOUT_SECONDS = 5.0
VALKEY_READ_MARGIN_SECONDS = 5.0

log = structlog.get_logger(__name__)


class WorkerApp:
    def __init__(
        self,
        config: Config,
        *,
        backend: StreamBackend,
        internal_api: InternalApi,
        board_sync: BoardSync,
        features: Mapping[str, Feature[Any, Any]],
    ) -> None:
        self._config = config
        self._backend = backend
        self._internal_api = internal_api
        self._board_sync = board_sync
        self._features = features
        self._health_server: HttpServer | None = None
        self._metrics_server: HttpServer | None = None
        self._consumers: list[StreamConsumer] = []

    @property
    def health_port(self) -> int:
        return self._require_server(self._health_server)

    @property
    def metrics_port(self) -> int:
        return self._require_server(self._metrics_server)

    async def start(self) -> None:
        self._health_server = HttpServer(
            self._config.health_addr,
            health_handler([self._backend.ping, self._internal_api.probe]),
        )
        self._metrics_server = HttpServer(self._config.metrics_addr, metrics_handler())
        await self._health_server.start()
        await self._metrics_server.start()
        runner = JobRunner(self._internal_api, self._board_sync, self._features)
        for spec in STREAM_SPECS:
            consumer = StreamConsumer(
                spec, self._backend, self._config.worker_consumer, runner
            )
            await consumer.start()
            self._consumers.append(consumer)

    async def stop(self) -> None:
        for consumer in self._consumers:
            await consumer.stop(SHUTDOWN_GRACE_SECONDS)
        self._consumers.clear()
        if self._health_server is not None:
            await self._health_server.stop()
        if self._metrics_server is not None:
            await self._metrics_server.stop()
        await self._backend.close()
        await self._internal_api.close()
        await self._board_sync.close()

    @staticmethod
    def _require_server(server: HttpServer | None) -> int:
        if server is None:
            raise RuntimeError("worker is not started")
        return server.port


def build_valkey(url: str) -> Valkey:
    # valkey-py defaults socket_timeout to 5 s, equal to the 5 s XREADGROUP block.
    # Every idle read then timed out. The read timeout must outlast the longest block.
    longest_block = max(spec.block_ms for spec in STREAM_SPECS) / 1000
    return Valkey.from_url(
        url,
        socket_timeout=longest_block + VALKEY_READ_MARGIN_SECONDS,
        socket_connect_timeout=VALKEY_CONNECT_TIMEOUT_SECONDS,
    )


def build_app(
    config: Config, features: Mapping[str, Feature[Any, Any]] | None = None
) -> WorkerApp:
    backend = ValkeyBackend(build_valkey(config.valkey_url))
    internal_api = HttpInternalApi(config.api_internal_url, config.internal_token)
    board_sync = GrpcBoardSync(
        config.sync_grpc_addr, ai_author=internal_api.ai_author_id
    )
    if features is None:
        # Groq validates tool arguments server-side and rejects them with HTTP
        # 400 (no retry). Gemini rejects large native schemas. Each provider
        # keeps the output mode it accepts.
        agents = AgentRunner(
            build_agent_set(
                build_model(config),
                native_output=config.llm_provider == PROVIDER_OPENAI_COMPATIBLE,
            )
        )
        embedder = FastembedEmbedder(config.embedding_model, config.model_cache_dir)
        features = build_features(
            agents,
            internal_api,
            board_sync,
            embedder=embedder,
            transcriber=WhisperTranscriber(
                config.whisper_model, config.model_cache_dir
            ),
        )
    return WorkerApp(
        config,
        backend=backend,
        internal_api=internal_api,
        board_sync=board_sync,
        features=features,
    )


async def run(
    config: Config, features: Mapping[str, Feature[Any, Any]] | None = None
) -> None:
    configure_logging(config.log_level)
    app = build_app(config, features)
    await app.start()
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)
    log.info("worker.started", consumer=config.worker_consumer)
    await stop.wait()
    log.info("worker.stopping")
    await app.stop()


def main() -> None:
    try:
        config = Config.from_env()
    except ConfigError as exc:
        raise SystemExit(f"config error: {exc}") from exc
    asyncio.run(run(config))
