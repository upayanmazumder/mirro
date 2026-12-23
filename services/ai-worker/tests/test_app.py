from __future__ import annotations

import asyncio
import signal
from collections.abc import Callable, Mapping, Sequence
from typing import Any, cast
from uuid import UUID

import httpx
import pytest

from conftest import JOB_ID, make_config
from mirro_worker import app as app_module
from mirro_worker.app import WorkerApp, build_app, build_valkey, main, run
from mirro_worker.clients.board_sync import BoardSync
from mirro_worker.clients.internal_api import InternalApi
from mirro_worker.config import Config, ConfigError
from mirro_worker.features.base import Feature, FeatureOutcome
from mirro_worker.gen.internal_api import AiJob, Thread, ThreadInput
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.queue.consumer import STREAM_SPECS, StreamBackend, StreamEntry


class FakeBackend(StreamBackend):
    def __init__(self) -> None:
        self.ping_value = True
        self.closed = False
        self.groups: list[str] = []

    async def ensure_group(self, stream: str, group: str) -> None:
        self.groups.append(stream)

    async def read_group(
        self, stream: str, group: str, consumer: str, block_ms: int
    ) -> list[StreamEntry]:
        await asyncio.sleep(0.005)
        return []

    async def auto_claim(
        self, stream: str, group: str, consumer: str, min_idle_ms: int
    ) -> list[StreamEntry]:
        return []

    async def delivery_count(self, stream: str, group: str, entry_id: str) -> int:
        return 0

    async def ack(self, stream: str, group: str, entry_id: str) -> None:
        return None

    async def add_dead(self, stream: str, job_id: str, maxlen: int) -> None:
        return None

    async def ping(self) -> bool:
        return self.ping_value

    async def close(self) -> None:
        self.closed = True


class FakeInternalApi:
    def __init__(self) -> None:
        self.probe_value = True
        self.closed = False

    async def start(self, job_id: UUID) -> AiJob:
        raise NotImplementedError

    async def progress(self, job_id: UUID, progress: int, stage: str) -> AiJob:
        raise NotImplementedError

    async def complete(
        self, job_id: UUID, result: dict[str, Any], changeset: dict[str, Any]
    ) -> AiJob:
        raise NotImplementedError

    async def fail(self, job_id: UUID, code: str) -> AiJob:
        raise NotImplementedError

    async def get_audio(self, job_id: UUID) -> tuple[bytes, str]:
        raise NotImplementedError

    async def create_thread(self, board_id: UUID, thread: ThreadInput) -> Thread:
        raise NotImplementedError

    async def delete_thread(self, thread_id: UUID) -> None:
        raise NotImplementedError

    async def ai_author_id(self) -> UUID:
        raise NotImplementedError

    async def probe(self) -> bool:
        return self.probe_value

    async def close(self) -> None:
        self.closed = True


class FakeBoardSync:
    def __init__(self) -> None:
        self.closed = False

    async def get_objects(self, board_id: str) -> list[sync_pb2.BoardObject]:
        return []

    async def apply_mutations(
        self,
        board_id: str,
        actor_user_id: str,
        origin: str,
        mutations: Sequence[sync_pb2.Mutation],
    ) -> sync_pb2.ApplyMutationsResponse:
        raise NotImplementedError

    async def revert_changeset(
        self, board_id: str, changeset_json: str, origin: str
    ) -> sync_pb2.RevertChangesetResponse:
        raise NotImplementedError

    async def save_version(
        self,
        board_id: str,
        name: str,
        kind: sync_pb2.VersionKind,
        created_by: str | None,
    ) -> sync_pb2.SaveVersionResponse:
        raise NotImplementedError

    async def restore_version(
        self, board_id: str, version_id: str, actor_user_id: str
    ) -> sync_pb2.RestoreVersionResponse:
        raise NotImplementedError

    async def close(self) -> None:
        self.closed = True


class FakeFeature:
    async def think(self, job: AiJob, objects: Sequence[sync_pb2.BoardObject]) -> str:
        return "state"

    async def layout(self, job: AiJob, state: str) -> str:
        return state

    async def apply(self, job: AiJob, plan: str) -> FeatureOutcome:
        return FeatureOutcome(result={}, changeset={})


def as_feature(feature: FakeFeature) -> Feature[Any, Any]:
    return feature


def as_internal(api: FakeInternalApi) -> InternalApi:
    return api


def as_board(board: FakeBoardSync) -> BoardSync:
    return board


async def test_worker_app_health_metrics_and_stop() -> None:
    config = make_config()
    backend = FakeBackend()
    internal = FakeInternalApi()
    board = FakeBoardSync()
    app = WorkerApp(
        config,
        backend=backend,
        internal_api=as_internal(internal),
        board_sync=as_board(board),
        features={"cluster": as_feature(FakeFeature())},
    )
    with pytest.raises(RuntimeError, match="not started"):
        _ = app.health_port
    with pytest.raises(RuntimeError, match="not started"):
        _ = app.metrics_port
    await app.start()
    try:
        async with httpx.AsyncClient() as client:
            health_base = f"http://127.0.0.1:{app.health_port}"
            metrics_base = f"http://127.0.0.1:{app.metrics_port}"
            assert (await client.get(f"{health_base}/health/live")).status_code == 200
            assert (await client.get(f"{health_base}/health/ready")).status_code == 200
            assert (await client.get(f"{metrics_base}/metrics")).status_code == 200
            backend.ping_value = False
            assert (await client.get(f"{health_base}/health/ready")).status_code == 503
            backend.ping_value = True
            internal.probe_value = False
            assert (await client.get(f"{health_base}/health/ready")).status_code == 503
        assert sorted(backend.groups) == ["mirro:ai-jobs", "mirro:voice-jobs"]
    finally:
        await app.stop()
    assert backend.closed is True
    assert internal.closed is True
    assert board.closed is True
    with pytest.raises(RuntimeError, match="not started"):
        _ = app.health_port


def test_build_app_fixture_provider() -> None:
    app = build_app(make_config())
    assert isinstance(app, WorkerApp)
    app_with_features = build_app(make_config(), {"cluster": as_feature(FakeFeature())})
    assert isinstance(app_with_features, WorkerApp)


def test_build_valkey_read_timeout_outlasts_block_time() -> None:
    client = build_valkey("redis://valkey:6379/0")
    kwargs = cast(dict[str, float], client.connection_pool.connection_kwargs)  # pyright: ignore[reportUnknownMemberType]
    longest_block = max(spec.block_ms for spec in STREAM_SPECS) / 1000
    assert kwargs["socket_timeout"] > longest_block
    assert kwargs["socket_connect_timeout"] == 5.0
    assert kwargs["socket_connect_timeout"] < kwargs["socket_timeout"]


class FakeApp:
    def __init__(self) -> None:
        self.started = asyncio.Event()
        self.stopped = False

    async def start(self) -> None:
        self.started.set()

    async def stop(self) -> None:
        self.stopped = True


async def test_run_waits_for_signal_and_stops(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = FakeApp()
    loop = asyncio.get_running_loop()
    handlers: dict[signal.Signals, Callable[[], None]] = {}

    def fake_add_signal_handler(
        sig: signal.Signals, callback: Callable[[], None]
    ) -> None:
        handlers[sig] = callback

    def fake_build_app(
        config: Config, features: Mapping[str, Feature[Any, Any]] | None = None
    ) -> WorkerApp:
        return cast(WorkerApp, fake)

    monkeypatch.setattr(loop, "add_signal_handler", fake_add_signal_handler)
    monkeypatch.setattr(app_module, "build_app", fake_build_app)
    task = asyncio.create_task(run(make_config(), {}))
    await fake.started.wait()
    assert signal.SIGINT in handlers
    assert signal.SIGTERM in handlers
    handlers[signal.SIGTERM]()
    await task
    assert fake.stopped is True


def test_main_exits_on_config_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("MIRRO_INTERNAL_TOKEN", raising=False)
    monkeypatch.setenv("MIRRO_LLM_PROVIDER", "fixture")
    for key in (
        "MIRRO_VALKEY_URL",
        "MIRRO_API_INTERNAL_URL",
        "MIRRO_SYNC_GRPC_ADDR",
        "MIRRO_WORKER_CONSUMER",
        "MIRRO_METRICS_ADDR",
    ):
        monkeypatch.delenv(key, raising=False)
    with pytest.raises(SystemExit, match="config error"):
        main()
    assert ConfigError is not None


def test_main_runs_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[tuple[str, Any]] = []

    async def fake_run(config: Config, features: Any = None) -> None:
        seen.append((config.worker_consumer, features))

    env = {
        "MIRRO_VALKEY_URL": "redis://valkey:6379",
        "MIRRO_API_INTERNAL_URL": "http://api:8081",
        "MIRRO_INTERNAL_TOKEN": "token",
        "MIRRO_SYNC_GRPC_ADDR": "sync:50051",
        "MIRRO_LLM_PROVIDER": "fixture",
        "MIRRO_WORKER_CONSUMER": "worker-env",
        "MIRRO_METRICS_ADDR": ":9090",
    }
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    monkeypatch.setattr(app_module, "run", fake_run)
    main()
    assert seen == [("worker-env", None)]
    assert JOB_ID is not None
