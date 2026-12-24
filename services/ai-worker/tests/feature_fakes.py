from __future__ import annotations

import json
from collections.abc import Sequence
from typing import Any
from uuid import UUID

from conftest import JOB_ID, make_job
from mirro_worker.clients.board_sync import BoardSync
from mirro_worker.clients.internal_api import InternalApi
from mirro_worker.features.base import Feature
from mirro_worker.gen.internal_api import AiJob, Thread, ThreadInput
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.layout.graphviz import WIDE_NODE_SEPARATION_INCHES
from mirro_worker.queue.runner import JobRunner


class FakeEmbedder:
    def __init__(self, vectors: dict[str, list[float]]) -> None:
        self._vectors = vectors
        self.seen: list[list[str]] = []

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        self.seen.append(list(texts))
        return [self._vectors[text] for text in texts]


class FakeDotRunner:
    def __init__(
        self,
        dot_json: dict[str, Any],
        *,
        top_down: dict[str, Any] | None = None,
        wide: dict[str, Any] | None = None,
    ) -> None:
        self._dot_json = dot_json
        self._top_down = top_down
        self._wide = wide
        self.sources: list[str] = []

    async def render(self, dot_source: str) -> dict[str, Any]:
        self.sources.append(dot_source)
        if self._top_down is not None and "rankdir=TB" in dot_source:
            return self._top_down
        if self._wide is not None and f"nodesep={WIDE_NODE_SEPARATION_INCHES}" in (
            dot_source
        ):
            return self._wide
        return self._dot_json


class FakeBoardSync:
    def __init__(
        self,
        objects: Sequence[sync_pb2.BoardObject] | None = None,
        changeset: dict[str, Any] | None = None,
    ) -> None:
        self.objects = list(objects or [])
        self.changeset = changeset or {
            "created": ["created-1"],
            "updated": [],
            "deleted": [],
        }
        self.calls: list[tuple[str, str, str, list[sync_pb2.Mutation]]] = []

    async def get_objects(self, board_id: str) -> list[sync_pb2.BoardObject]:
        del board_id
        return list(self.objects)

    async def apply_mutations(
        self,
        board_id: str,
        actor_user_id: str,
        origin: str,
        mutations: Sequence[sync_pb2.Mutation],
    ) -> sync_pb2.ApplyMutationsResponse:
        self.calls.append((board_id, actor_user_id, origin, list(mutations)))
        return sync_pb2.ApplyMutationsResponse(
            object_ids=[],
            changeset_json=json.dumps(self.changeset),
        )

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


class FakeInternalApi:
    def __init__(
        self,
        job: AiJob | None = None,
        *,
        cancel_at: int | None = None,
    ) -> None:
        self.job = job or make_job()
        self.cancel_at = cancel_at
        self.stages: list[tuple[int, str]] = []
        self.completed: list[tuple[dict[str, Any], dict[str, Any]]] = []
        self.failures: list[str] = []
        self.started: list[UUID] = []

    async def start(self, job_id: UUID) -> AiJob:
        self.started.append(job_id)
        return self.job

    async def progress(self, job_id: UUID, progress: int, stage: str) -> AiJob:
        del job_id
        self.stages.append((progress, stage))
        if self.cancel_at == progress:
            return make_job(status="canceled")
        return self.job

    async def complete(
        self, job_id: UUID, result: dict[str, Any], changeset: dict[str, Any]
    ) -> AiJob:
        del job_id
        self.completed.append((result, changeset))
        return self.job

    async def fail(self, job_id: UUID, code: str) -> AiJob:
        del job_id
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


def make_runner(
    internal: FakeInternalApi,
    board: FakeBoardSync,
    features: dict[str, Feature[Any, Any]],
) -> JobRunner:
    return JobRunner(as_internal(internal), as_board(board), features)


def as_internal(api: FakeInternalApi) -> InternalApi:
    return api


def as_board(board: FakeBoardSync) -> BoardSync:
    return board


JOB = JOB_ID
