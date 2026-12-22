from __future__ import annotations

import asyncio
from collections.abc import Sequence
from typing import Any
from uuid import UUID

import pytest
from prometheus_client import generate_latest

from conftest import JOB_ID, make_job
from mirro_worker.clients.board_sync import BoardSync
from mirro_worker.clients.internal_api import InternalApi
from mirro_worker.errors import (
    InternalApiError,
    InternalApiTransportError,
    JobStateConflict,
    WorkerError,
)
from mirro_worker.features.base import Feature, FeatureOutcome
from mirro_worker.gen.internal_api import AiJob, Thread, ThreadInput
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.queue.runner import JobRunner


class FakeInternalApi:
    def __init__(self, job: AiJob | None = None) -> None:
        self.job = job or make_job()
        self.start_error: Exception | None = None
        self.progress_error: Exception | None = None
        self.complete_error: Exception | None = None
        self.fail_error: Exception | None = None
        self.stages: list[tuple[int, str]] = []
        self.completed: list[tuple[dict[str, Any], dict[str, Any]]] = []
        self.failures: list[str] = []
        self.cancel_at: int | None = None

    async def start(self, job_id: UUID) -> AiJob:
        if self.start_error is not None:
            raise self.start_error
        return self.job

    async def progress(self, job_id: UUID, progress: int, stage: str) -> AiJob:
        if self.progress_error is not None:
            raise self.progress_error
        self.stages.append((progress, stage))
        if self.cancel_at == progress:
            return make_job(status="canceled")
        return self.job

    async def complete(
        self, job_id: UUID, result: dict[str, Any], changeset: dict[str, Any]
    ) -> AiJob:
        if self.complete_error is not None:
            raise self.complete_error
        self.completed.append((result, changeset))
        return self.job

    async def fail(self, job_id: UUID, code: str) -> AiJob:
        if self.fail_error is not None:
            raise self.fail_error
        self.failures.append(code)
        return self.job

    async def get_audio(self, job_id: UUID) -> tuple[bytes, str]:
        raise NotImplementedError

    async def create_thread(self, board_id: UUID, thread: ThreadInput) -> Thread:
        raise NotImplementedError

    async def delete_thread(self, thread_id: UUID) -> None:
        raise NotImplementedError

    async def ai_author_id(self) -> UUID:
        raise NotImplementedError

    async def probe(self) -> bool:
        return True

    async def close(self) -> None:
        return None


class FakeBoardSync:
    def __init__(self) -> None:
        self.called: list[str] = []
        self.error: Exception | None = None

    async def get_objects(self, board_id: str) -> list[sync_pb2.BoardObject]:
        self.called.append(board_id)
        if self.error is not None:
            raise self.error
        return [sync_pb2.BoardObject(id="o1")]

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
        return None


class FakeFeature:
    def __init__(
        self,
        error: BaseException | None = None,
        apply_error: BaseException | None = None,
    ) -> None:
        self.error = error
        self.apply_error = apply_error
        self.objects: list[sync_pb2.BoardObject] = []
        self.applied = False

    async def think(self, job: AiJob, objects: Sequence[sync_pb2.BoardObject]) -> str:
        self.objects = list(objects)
        if self.error is not None:
            raise self.error
        return "state"

    async def layout(self, job: AiJob, state: str) -> list[str]:
        if self.apply_error is not None:
            raise self.apply_error
        return [state]

    async def apply(self, job: AiJob, plan: list[str]) -> FeatureOutcome:
        self.applied = True
        return FeatureOutcome(result={"plan": plan}, changeset={"created": ["o1"]})


def make_runner(
    internal: FakeInternalApi,
    board: FakeBoardSync,
    features: dict[str, Feature[Any, Any]],
) -> JobRunner:
    return JobRunner(_as_internal(internal), _as_board(board), features)


def _as_internal(api: FakeInternalApi) -> InternalApi:
    return api


def _as_board(board: FakeBoardSync) -> BoardSync:
    return board


async def test_runner_success_reports_stages() -> None:
    internal = FakeInternalApi()
    board = FakeBoardSync()
    feature = FakeFeature()
    runner = make_runner(internal, board, {"cluster": feature})
    assert await runner.process(str(JOB_ID)) is True
    assert internal.stages == [
        (10, "Reading board"),
        (40, "Thinking"),
        (70, "Laying out"),
        (90, "Applying"),
        (100, "Done"),
    ]
    assert board.called == [str(make_job().board_id)]
    assert feature.objects[0].id == "o1"
    assert internal.completed == [({"plan": ["state"]}, {"created": ["o1"]})]
    assert feature.applied is True
    assert internal.failures == []
    assert 'mirro_ai_jobs_total{feature="cluster",outcome="succeeded"}' in (
        generate_latest().decode()
    )


async def test_runner_start_failures() -> None:
    internal = FakeInternalApi()
    runner = make_runner(internal, FakeBoardSync(), {})
    assert await runner.process("not-a-uuid") is True
    internal.start_error = JobStateConflict("conflict")
    assert await runner.process(str(JOB_ID)) is True
    internal.start_error = InternalApiTransportError("down")
    assert await runner.process(str(JOB_ID)) is False
    internal.start_error = InternalApiError(404, "ai_job_not_found")
    assert await runner.process(str(JOB_ID)) is True
    internal.start_error = InternalApiError(500, "internal_error")
    assert await runner.process(str(JOB_ID)) is False


async def test_runner_cancel_before_apply() -> None:
    internal = FakeInternalApi()
    internal.cancel_at = 90
    feature = FakeFeature()
    runner = make_runner(internal, FakeBoardSync(), {"cluster": feature})
    assert await runner.process(str(JOB_ID)) is True
    assert feature.applied is False
    assert internal.completed == []
    assert (90, "Applying") in internal.stages

    internal = FakeInternalApi()
    internal.cancel_at = 40
    feature = FakeFeature()
    runner = make_runner(internal, FakeBoardSync(), {"cluster": feature})
    assert await runner.process(str(JOB_ID)) is True
    assert feature.applied is False


async def test_runner_state_conflict_and_failures() -> None:
    internal = FakeInternalApi()
    internal.progress_error = JobStateConflict("gone")
    runner = make_runner(internal, FakeBoardSync(), {"cluster": FakeFeature()})
    assert await runner.process(str(JOB_ID)) is True

    internal = FakeInternalApi()
    board = FakeBoardSync()
    board.error = WorkerError("board_not_found")
    runner = make_runner(internal, board, {"cluster": FakeFeature()})
    assert await runner.process(str(JOB_ID)) is True
    assert internal.failures == ["board_not_found"]

    internal = FakeInternalApi()
    feature = FakeFeature(error=WorkerError("ai_provider_unavailable"))
    runner = make_runner(internal, FakeBoardSync(), {"cluster": feature})
    assert await runner.process(str(JOB_ID)) is True
    assert internal.failures == ["ai_provider_unavailable"]

    internal = FakeInternalApi()
    unknown = make_job(kind="diagram")
    internal.job = unknown
    runner = make_runner(internal, FakeBoardSync(), {})
    assert await runner.process(str(JOB_ID)) is True
    assert internal.failures == ["internal_error"]


async def test_runner_unexpected_and_transport_errors() -> None:
    internal = FakeInternalApi()
    feature = FakeFeature(apply_error=RuntimeError("boom"))
    runner = make_runner(internal, FakeBoardSync(), {"cluster": feature})
    assert await runner.process(str(JOB_ID)) is True
    assert internal.failures == ["internal_error"]

    internal = FakeInternalApi()
    internal.fail_error = InternalApiTransportError("down")
    feature = FakeFeature(error=WorkerError("ai_job_timeout"))
    runner = make_runner(internal, FakeBoardSync(), {"cluster": feature})
    assert await runner.process(str(JOB_ID)) is False

    internal = FakeInternalApi()
    internal.fail_error = JobStateConflict("done")
    feature = FakeFeature(error=WorkerError("ai_job_timeout"))
    runner = make_runner(internal, FakeBoardSync(), {"cluster": feature})
    assert await runner.process(str(JOB_ID)) is True

    internal = FakeInternalApi()
    internal.complete_error = InternalApiTransportError("down")
    runner = make_runner(internal, FakeBoardSync(), {"cluster": FakeFeature()})
    assert await runner.process(str(JOB_ID)) is False

    internal = FakeInternalApi()
    internal.complete_error = InternalApiError(500, "internal_error")
    runner = make_runner(internal, FakeBoardSync(), {"cluster": FakeFeature()})
    assert await runner.process(str(JOB_ID)) is False

    internal = FakeInternalApi()
    internal.complete_error = InternalApiError(404, "ai_job_not_found")
    runner = make_runner(internal, FakeBoardSync(), {"cluster": FakeFeature()})
    assert await runner.process(str(JOB_ID)) is True


async def test_runner_fail_exhausted() -> None:
    internal = FakeInternalApi()
    runner = make_runner(internal, FakeBoardSync(), {})
    assert await runner.fail_exhausted(str(JOB_ID)) is True
    assert internal.failures == ["ai_job_retries_exhausted"]
    assert await runner.fail_exhausted("bad") is True
    internal.fail_error = JobStateConflict("done")
    assert await runner.fail_exhausted(str(JOB_ID)) is True
    internal.fail_error = InternalApiTransportError("down")
    assert await runner.fail_exhausted(str(JOB_ID)) is False


async def test_runner_propagates_cancellation() -> None:
    internal = FakeInternalApi()
    feature = FakeFeature(error=asyncio.CancelledError())
    runner = make_runner(internal, FakeBoardSync(), {"cluster": feature})
    with pytest.raises(asyncio.CancelledError):
        await runner.process(str(JOB_ID))
