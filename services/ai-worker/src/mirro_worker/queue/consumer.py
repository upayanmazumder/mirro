from __future__ import annotations

import asyncio
from collections.abc import Awaitable
from dataclasses import dataclass
from typing import Any, cast

import structlog

from mirro_worker.metrics import (
    JOBS_IN_PROGRESS,
    record_dead_letter,
    record_stream,
    record_stream_lag,
)
from mirro_worker.queue.runner import JobProcessor

GROUP = "mirro-workers"
AI_STREAM = "mirro:ai-jobs"
VOICE_STREAM = "mirro:voice-jobs"
DEAD_LETTER_STREAM = "mirro:ai-jobs:dead"
CLAIM_BATCH = 10

log = structlog.get_logger(__name__)


@dataclass(frozen=True, slots=True)
class StreamSpec:
    stream: str
    concurrency: int
    group: str = GROUP
    block_ms: int = 5000
    claim_interval: float = 30.0
    claim_idle_ms: int = 120_000
    dead_letter_after: int = 3
    maxlen: int = 10_000
    lag_interval: float = 5.0


STREAM_SPECS = (
    StreamSpec(stream=AI_STREAM, concurrency=2),
    StreamSpec(stream=VOICE_STREAM, concurrency=1),
)

StreamEntry = tuple[str, dict[str, str]]


class StreamBackend:
    async def ensure_group(self, stream: str, group: str) -> None:
        raise NotImplementedError

    async def read_group(
        self, stream: str, group: str, consumer: str, block_ms: int
    ) -> list[StreamEntry]:
        raise NotImplementedError

    async def auto_claim(
        self, stream: str, group: str, consumer: str, min_idle_ms: int
    ) -> list[StreamEntry]:
        raise NotImplementedError

    async def delivery_count(self, stream: str, group: str, entry_id: str) -> int:
        raise NotImplementedError

    async def ack(self, stream: str, group: str, entry_id: str) -> None:
        raise NotImplementedError

    async def add_dead(self, stream: str, job_id: str, maxlen: int) -> None:
        raise NotImplementedError

    async def stream_lag(self, stream: str, group: str) -> int:
        raise NotImplementedError

    async def ping(self) -> bool:
        raise NotImplementedError

    async def close(self) -> None:
        raise NotImplementedError


class ValkeyBackend(StreamBackend):
    def __init__(self, client: Any) -> None:
        self._client = client

    async def ensure_group(self, stream: str, group: str) -> None:
        try:
            await self._call(
                self._client.xgroup_create(stream, group, id="0", mkstream=True)
            )
        except Exception as exc:
            if "BUSYGROUP" not in str(exc):
                raise

    async def read_group(
        self, stream: str, group: str, consumer: str, block_ms: int
    ) -> list[StreamEntry]:
        response = await self._call(
            self._client.xreadgroup(
                group, consumer, {stream: ">"}, count=1, block=block_ms
            )
        )
        if not response:
            return []
        entries: list[StreamEntry] = []
        for item in cast(list[Any], response):
            _stream, messages = cast(tuple[Any, Any], item)
            for entry in cast(list[Any], messages or []):
                pair = cast(tuple[Any, Any], entry)
                entries.append(_decode_entry(pair[0], pair[1]))
        return entries

    async def auto_claim(
        self, stream: str, group: str, consumer: str, min_idle_ms: int
    ) -> list[StreamEntry]:
        entries: list[StreamEntry] = []
        start_id = "0-0"
        for _ in range(10):
            response = await self._call(
                self._client.xautoclaim(
                    stream,
                    group,
                    consumer,
                    min_idle_ms,
                    start_id=start_id,
                    count=CLAIM_BATCH,
                )
            )
            next_id = _decode(next_id_value(response))
            claimed = cast(list[Any], response[1] or [])
            for entry in claimed:
                pair = cast(tuple[Any, Any], entry)
                entries.append(_decode_entry(pair[0], pair[1]))
            if not claimed or next_id == "0-0":
                break
            start_id = next_id
        return entries

    async def delivery_count(self, stream: str, group: str, entry_id: str) -> int:
        pending = cast(
            list[Any],
            await self._call(
                self._client.xpending_range(
                    stream, group, min=entry_id, max=entry_id, count=1
                )
            ),
        )
        if not pending:
            return 0
        entry = pending[0]
        mapping = _as_str_dict(entry)
        if mapping is not None:
            return int(mapping.get("times_delivered", 0))
        return int(cast(tuple[Any, Any, Any, Any], entry)[3])

    async def ack(self, stream: str, group: str, entry_id: str) -> None:
        await self._call(self._client.xack(stream, group, entry_id))

    async def add_dead(self, stream: str, job_id: str, maxlen: int) -> None:
        await self._call(
            self._client.xadd(
                stream, {"job_id": job_id}, maxlen=maxlen, approximate=True
            )
        )

    async def stream_lag(self, stream: str, group: str) -> int:
        groups = cast(
            list[Any] | None, await self._call(self._client.xinfo_groups(stream))
        )
        for item in groups or []:
            mapping = _str_keyed(item)
            if _decode(mapping.get("name", "")) != group:
                continue
            lag = mapping.get("lag")
            if lag is not None:
                return int(lag)
            return int(mapping.get("pending", 0))
        return 0

    async def ping(self) -> bool:
        return bool(await self._call(self._client.ping()))

    async def close(self) -> None:
        await self._call(self._client.aclose())

    @staticmethod
    async def _call(value: Any) -> Any:
        return await cast(Awaitable[Any], value)


class StreamConsumer:
    def __init__(
        self,
        spec: StreamSpec,
        backend: StreamBackend,
        consumer_name: str,
        processor: JobProcessor,
    ) -> None:
        self._spec = spec
        self._backend = backend
        self._consumer_name = consumer_name
        self._processor = processor
        self._stop = asyncio.Event()
        self._sem = asyncio.Semaphore(spec.concurrency)
        self._inflight: set[asyncio.Task[None]] = set()
        self._loops: list[asyncio.Task[None]] = []

    async def start(self) -> None:
        await self._backend.ensure_group(self._spec.stream, self._spec.group)
        await self.update_lag()
        self._loops = [
            asyncio.create_task(self._poll_loop()),
            asyncio.create_task(self._reclaim_loop()),
            asyncio.create_task(self._lag_loop()),
        ]

    async def stop(self, grace: float = 20.0) -> None:
        self._stop.set()
        if self._loops:
            await asyncio.gather(*self._loops, return_exceptions=True)
        if self._inflight:
            _done, pending = await asyncio.wait(self._inflight, timeout=grace)
            for task in pending:
                task.cancel()
            if pending:
                await asyncio.gather(*pending, return_exceptions=True)

    async def _poll_loop(self) -> None:
        while not self._stop.is_set():
            try:
                entries = await self._backend.read_group(
                    self._spec.stream,
                    self._spec.group,
                    self._consumer_name,
                    self._spec.block_ms,
                )
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.warning(
                    "stream.read_error", stream=self._spec.stream, error=str(exc)
                )
                await self._sleep(1.0)
                continue
            for entry_id, fields in entries:
                await self._dispatch(entry_id, fields, dead_letter=False)

    async def _lag_loop(self) -> None:
        while not self._stop.is_set():
            try:
                await asyncio.wait_for(
                    self._stop.wait(), timeout=self._spec.lag_interval
                )
            except TimeoutError:
                pass
            if self._stop.is_set():
                break
            await self.update_lag()

    async def update_lag(self) -> None:
        try:
            lag = await self._backend.stream_lag(self._spec.stream, self._spec.group)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("stream.lag_error", stream=self._spec.stream, error=str(exc))
            return
        record_stream_lag(self._spec.stream, lag)

    async def _reclaim_loop(self) -> None:
        while not self._stop.is_set():
            try:
                await asyncio.wait_for(
                    self._stop.wait(), timeout=self._spec.claim_interval
                )
            except TimeoutError:
                pass
            if self._stop.is_set():
                break
            await self.reclaim_once()

    async def reclaim_once(self) -> None:
        try:
            entries = await self._backend.auto_claim(
                self._spec.stream,
                self._spec.group,
                self._consumer_name,
                self._spec.claim_idle_ms,
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("stream.claim_error", stream=self._spec.stream, error=str(exc))
            return
        for entry_id, fields in entries:
            try:
                count = await self._backend.delivery_count(
                    self._spec.stream, self._spec.group, entry_id
                )
            except Exception as exc:
                log.warning(
                    "stream.pending_error", stream=self._spec.stream, error=str(exc)
                )
                continue
            if count >= self._spec.dead_letter_after:
                await self._dispatch(entry_id, fields, dead_letter=True)
            else:
                await self._dispatch(entry_id, fields, dead_letter=False)

    async def _dispatch(
        self, entry_id: str, fields: dict[str, str], *, dead_letter: bool
    ) -> None:
        await self._sem.acquire()
        task = asyncio.create_task(
            self._tracked(entry_id, fields, dead_letter=dead_letter)
        )
        self._inflight.add(task)

    async def _tracked(
        self, entry_id: str, fields: dict[str, str], *, dead_letter: bool
    ) -> None:
        task = asyncio.current_task()
        JOBS_IN_PROGRESS.labels(stream=self._spec.stream).inc()
        try:
            if dead_letter:
                await self._dead_letter_entry(entry_id, fields)
            else:
                await self._run_entry(entry_id, fields)
        finally:
            JOBS_IN_PROGRESS.labels(stream=self._spec.stream).dec()
            self._sem.release()
            if task is not None:
                self._inflight.discard(task)

    async def _run_entry(self, entry_id: str, fields: dict[str, str]) -> None:
        job_id = fields.get("job_id", "")
        if not job_id:
            log.warning(
                "stream.missing_job_id", stream=self._spec.stream, entry_id=entry_id
            )
            await self._dead_letter_entry(entry_id, fields)
            return
        try:
            acknowledged = await self._processor.process(job_id)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.exception("stream.process_error", job_id=job_id, error=str(exc))
            acknowledged = False
        if not acknowledged:
            record_stream(self._spec.stream, "unacked")
            return
        try:
            await self._backend.ack(self._spec.stream, self._spec.group, entry_id)
            record_stream(self._spec.stream, "acked")
        except Exception as exc:
            log.warning("stream.ack_error", stream=self._spec.stream, error=str(exc))
            record_stream(self._spec.stream, "ack_error")

    async def _dead_letter_entry(self, entry_id: str, fields: dict[str, str]) -> None:
        job_id = fields.get("job_id", "")
        try:
            await self._backend.add_dead(DEAD_LETTER_STREAM, job_id, self._spec.maxlen)
        except Exception as exc:
            log.warning(
                "stream.dead_letter_error", stream=self._spec.stream, error=str(exc)
            )
            record_stream(self._spec.stream, "dead_letter_error")
            return
        record_dead_letter(self._spec.stream)
        acknowledged = True
        if job_id:
            try:
                acknowledged = await self._processor.fail_exhausted(job_id)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.warning(
                    "stream.fail_exhausted_error", job_id=job_id, error=str(exc)
                )
                acknowledged = False
        if not acknowledged:
            record_stream(self._spec.stream, "dead_letter_unacked")
            return
        try:
            await self._backend.ack(self._spec.stream, self._spec.group, entry_id)
            record_stream(self._spec.stream, "dead_lettered")
        except Exception as exc:
            log.warning("stream.ack_error", stream=self._spec.stream, error=str(exc))
            record_stream(self._spec.stream, "ack_error")

    async def _sleep(self, seconds: float) -> None:
        try:
            await asyncio.wait_for(self._stop.wait(), timeout=seconds)
        except TimeoutError:
            pass


def _decode(value: Any) -> str:
    if isinstance(value, bytes):
        return value.decode()
    return str(value)


def _as_str_dict(value: Any) -> dict[str, Any] | None:
    if isinstance(value, dict):
        return cast(dict[str, Any], value)
    return None


def _str_keyed(value: Any) -> dict[str, Any]:
    mapping = _as_str_dict(value)
    if mapping is None:
        return {}
    return {_decode(key): item for key, item in mapping.items()}


def _decode_entry(entry_id: Any, fields: Any) -> StreamEntry:
    mapping = _as_str_dict(fields) or {}
    return _decode(entry_id), {
        _decode(key): _decode(value) for key, value in mapping.items()
    }


def next_id_value(response: Any) -> Any:
    if isinstance(response, dict):
        return cast(dict[str, Any], response).get("next", "0-0")
    if isinstance(response, list):
        items = cast(list[Any], response)
        if items:
            return items[0]
    return "0-0"
