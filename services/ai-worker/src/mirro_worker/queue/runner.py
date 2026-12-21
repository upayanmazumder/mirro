from __future__ import annotations

import time
from collections.abc import Mapping
from typing import Any, Protocol
from uuid import UUID

import structlog

from mirro_worker.clients.board_sync import BoardSync
from mirro_worker.clients.internal_api import InternalApi
from mirro_worker.errors import (
    InternalApiError,
    InternalApiTransportError,
    JobCanceled,
    JobStateConflict,
    WorkerError,
)
from mirro_worker.features.base import Feature
from mirro_worker.gen.internal_api import AiJob
from mirro_worker.metrics import record_job

STAGE_READING_BOARD = (10, "Reading board")
STAGE_THINKING = (40, "Thinking")
STAGE_LAYING_OUT = (70, "Laying out")
STAGE_APPLYING = (90, "Applying")
STAGE_DONE = (100, "Done")

log = structlog.get_logger(__name__)


class JobProcessor(Protocol):
    async def process(self, job_id: str) -> bool: ...
    async def fail_exhausted(self, job_id: str) -> bool: ...


class JobRunner:
    def __init__(
        self,
        internal_api: InternalApi,
        board_sync: BoardSync,
        features: Mapping[str, Feature[Any, Any]],
    ) -> None:
        self._internal = internal_api
        self._board_sync = board_sync
        self._features = features

    async def process(self, job_id: str) -> bool:
        try:
            uuid = UUID(job_id)
        except ValueError:
            log.warning("job.invalid_id", job_id=job_id)
            return True
        try:
            job = await self._internal.start(uuid)
        except JobStateConflict:
            log.info("job.start_conflict", job_id=job_id)
            return True
        except InternalApiTransportError as exc:
            log.warning("job.start_transport_error", job_id=job_id, error=str(exc))
            return False
        except InternalApiError as exc:
            log.warning("job.start_api_error", job_id=job_id, status=exc.status)
            return exc.status == 404
        started = time.perf_counter()
        kind = job.kind.root
        outcome = "failed"
        acknowledged = False
        try:
            await self._execute(job)
            outcome = "succeeded"
            acknowledged = True
        except JobCanceled:
            outcome = "skipped"
            log.info("job.canceled", job_id=job_id)
            acknowledged = True
        except JobStateConflict:
            outcome = "skipped"
            log.info("job.state_conflict", job_id=job_id)
            acknowledged = True
        except WorkerError as exc:
            log.warning("job.failed", job_id=job_id, code=exc.code)
            acknowledged = await self._fail(job.id, exc.code)
        except InternalApiTransportError as exc:
            log.warning("job.api_transport_error", job_id=job_id, error=str(exc))
            acknowledged = False
        except InternalApiError as exc:
            log.warning("job.api_error", job_id=job_id, status=exc.status)
            acknowledged = exc.status == 404
        except Exception as exc:
            log.exception("job.unexpected_error", job_id=job_id)
            acknowledged = await self._fail(job.id, "internal_error", cause=exc)
        record_job(kind, outcome, time.perf_counter() - started)
        return acknowledged

    async def fail_exhausted(self, job_id: str) -> bool:
        try:
            uuid = UUID(job_id)
        except ValueError:
            log.warning("job.invalid_id", job_id=job_id)
            return True
        return await self._fail(uuid, "ai_job_retries_exhausted")

    async def _execute(self, job: AiJob) -> None:
        feature = self._features.get(job.kind.root)
        if feature is None:
            raise WorkerError("internal_error")
        await self._report(job, STAGE_READING_BOARD)
        objects = await self._board_sync.get_objects(str(job.board_id))
        await self._report(job, STAGE_THINKING)
        state = await feature.think(job, objects)
        await self._report(job, STAGE_LAYING_OUT)
        plan = await feature.layout(job, state)
        await self._report(job, STAGE_APPLYING)
        outcome = await feature.apply(job, plan)
        await self._report(job, STAGE_DONE)
        await self._internal.complete(job.id, outcome.result, outcome.changeset)

    async def _report(self, job: AiJob, stage: tuple[int, str]) -> None:
        progress, label = stage
        updated = await self._internal.progress(job.id, progress, label)
        if updated.status.root == "canceled":
            raise JobCanceled

    async def _fail(
        self, job_id: UUID, code: str, *, cause: Exception | None = None
    ) -> bool:
        try:
            await self._internal.fail(job_id, code)
        except JobStateConflict:
            log.info("job.fail_conflict", job_id=str(job_id))
            return True
        except (InternalApiTransportError, InternalApiError) as exc:
            log.warning("job.fail_error", job_id=str(job_id), error=str(exc))
            return False
        if cause is not None:
            log.error(
                "job.failure_cause", job_id=str(job_id), code=code, error=str(cause)
            )
        return True
