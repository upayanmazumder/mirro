from __future__ import annotations

import asyncio
from typing import Any

from prometheus_client import generate_latest

from mirro_worker.queue.consumer import (
    AI_STREAM,
    DEAD_LETTER_STREAM,
    GROUP,
    STREAM_SPECS,
    VOICE_STREAM,
    StreamBackend,
    StreamConsumer,
    StreamEntry,
    StreamSpec,
    ValkeyBackend,
    next_id_value,
)


class FakeValkey:
    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[Any, ...]]] = []
        self.group_error: Exception | None = None
        self.read_response: Any = []
        self.claim_responses: list[Any] = []
        self.pending_response: Any = []
        self.groups_info: Any = []
        self.ping_result: Any = True
        self.closed = False

    async def xgroup_create(self, *args: Any, **kwargs: Any) -> bool:
        self.calls.append(("xgroup_create", args))
        if self.group_error is not None:
            raise self.group_error
        return True

    async def xreadgroup(self, *args: Any, **kwargs: Any) -> Any:
        self.calls.append(("xreadgroup", args))
        return self.read_response

    async def xautoclaim(self, *args: Any, **kwargs: Any) -> Any:
        self.calls.append(("xautoclaim", args))
        if self.claim_responses:
            return self.claim_responses.pop(0)
        return [b"0-0", [], []]

    async def xpending_range(self, *args: Any, **kwargs: Any) -> Any:
        self.calls.append(("xpending_range", args))
        return self.pending_response

    async def xinfo_groups(self, *args: Any, **kwargs: Any) -> Any:
        self.calls.append(("xinfo_groups", args))
        return self.groups_info

    async def xack(self, *args: Any) -> int:
        self.calls.append(("xack", args))
        return 1

    async def xadd(self, *args: Any, **kwargs: Any) -> bytes:
        self.calls.append(("xadd", args))
        return b"1-0"

    async def ping(self) -> bool:
        return bool(self.ping_result)

    async def aclose(self) -> None:
        self.closed = True


async def test_valkey_backend_operations() -> None:
    fake = FakeValkey()
    backend = ValkeyBackend(fake)
    await backend.ensure_group("s", GROUP)
    fake.group_error = Exception("BUSYGROUP consumer group name already exists")
    await backend.ensure_group("s", GROUP)
    fake.group_error = Exception("NOGROUP")
    try:
        await backend.ensure_group("s", GROUP)
    except Exception as exc:
        assert "NOGROUP" in str(exc)
    else:
        raise AssertionError("expected error")

    fake.read_response = [[b"mirro:ai-jobs", [(b"1-0", {b"job_id": b"j1"})]]]
    assert await backend.read_group("s", GROUP, "c", 5000) == [
        ("1-0", {"job_id": "j1"})
    ]
    fake.read_response = None
    assert await backend.read_group("s", GROUP, "c", 5000) == []
    fake.read_response = [["s", [("9-0", {"job_id": "j9"})]]]
    decoded = await backend.read_group("s", GROUP, "c", 5000)
    assert decoded == [("9-0", {"job_id": "j9"})]

    fake.claim_responses = [
        [b"5-0", [(b"2-0", {b"job_id": b"j2"})], []],
        [b"0-0", [], []],
    ]
    claimed = await backend.auto_claim("s", GROUP, "c", 120000)
    assert claimed == [("2-0", {"job_id": "j2"})]
    fake.claim_responses = [[b"0-0", [], []]]
    assert await backend.auto_claim("s", GROUP, "c", 120000) == []

    fake.pending_response = [{"times_delivered": 3}]
    assert await backend.delivery_count("s", GROUP, "1-0") == 3
    fake.pending_response = [[b"1-0", b"c", 10, 2]]
    assert await backend.delivery_count("s", GROUP, "1-0") == 2
    fake.pending_response = []
    assert await backend.delivery_count("s", GROUP, "1-0") == 0

    fake.groups_info = [
        {b"name": b"other", b"lag": 9},
        {b"name": GROUP.encode(), b"lag": 4},
    ]
    assert await backend.stream_lag("s", GROUP) == 4
    fake.groups_info = [{"name": GROUP, "lag": None, "pending": 6}]
    assert await backend.stream_lag("s", GROUP) == 6
    fake.groups_info = []
    assert await backend.stream_lag("s", GROUP) == 0

    await backend.ack("s", GROUP, "1-0")
    await backend.add_dead(DEAD_LETTER_STREAM, "j1", 10)
    assert await backend.ping() is True
    await backend.close()
    assert fake.closed is True
    names = [name for name, _ in fake.calls]
    assert "xack" in names
    assert "xadd" in names


class FakeBackend(StreamBackend):
    def __init__(self) -> None:
        self.groups: list[tuple[str, str]] = []
        self.read_queue: list[StreamEntry | Exception] = []
        self.read_event = asyncio.Event()
        self.read_count = 0
        self.ack_entries: list[tuple[str, str]] = []
        self.ack_error: Exception | None = None
        self.dead: list[tuple[str, str, int]] = []
        self.dead_error: Exception | None = None
        self.claims: list[StreamEntry] = []
        self.claim_error: Exception | None = None
        self.counts: dict[str, int] = {}
        self.count_error: Exception | None = None
        self.closed = False
        self.ping_value = True
        self.lag = 0

    async def ensure_group(self, stream: str, group: str) -> None:
        self.groups.append((stream, group))

    async def read_group(
        self, stream: str, group: str, consumer: str, block_ms: int
    ) -> list[StreamEntry]:
        self.read_count += 1
        self.read_event.set()
        if self.read_queue:
            item = self.read_queue.pop(0)
            if isinstance(item, Exception):
                raise item
            return [item]
        await asyncio.sleep(0.005)
        return []

    async def auto_claim(
        self, stream: str, group: str, consumer: str, min_idle_ms: int
    ) -> list[StreamEntry]:
        if self.claim_error is not None:
            raise self.claim_error
        entries = list(self.claims)
        self.claims.clear()
        return entries

    async def delivery_count(self, stream: str, group: str, entry_id: str) -> int:
        if self.count_error is not None:
            raise self.count_error
        return self.counts.get(entry_id, 0)

    async def ack(self, stream: str, group: str, entry_id: str) -> None:
        if self.ack_error is not None:
            raise self.ack_error
        self.ack_entries.append((stream, entry_id))

    async def add_dead(self, stream: str, job_id: str, maxlen: int) -> None:
        if self.dead_error is not None:
            raise self.dead_error
        self.dead.append((stream, job_id, maxlen))

    async def stream_lag(self, stream: str, group: str) -> int:
        return self.lag

    async def ping(self) -> bool:
        return self.ping_value

    async def close(self) -> None:
        self.closed = True


class FakeProcessor:
    def __init__(self, result: bool = True, error: Exception | None = None) -> None:
        self.result = result
        self.error = error
        self.calls: list[str] = []
        self.fail_calls: list[str] = []
        self.fail_result = True
        self.fail_error: Exception | None = None
        self.started = asyncio.Event()
        self.release = asyncio.Event()
        self.block = False

    async def process(self, job_id: str) -> bool:
        self.calls.append(job_id)
        self.started.set()
        if self.block:
            await self.release.wait()
        if self.error is not None:
            raise self.error
        return self.result

    async def fail_exhausted(self, job_id: str) -> bool:
        self.fail_calls.append(job_id)
        if self.fail_error is not None:
            raise self.fail_error
        return self.fail_result


def spec(**overrides: Any) -> StreamSpec:
    values: dict[str, Any] = {
        "stream": AI_STREAM,
        "concurrency": 2,
        "block_ms": 1,
        "claim_interval": 100.0,
    }
    values.update(overrides)
    return StreamSpec(**values)


async def wait_for(predicate: Any, attempts: int = 200) -> None:
    for _ in range(attempts):
        if predicate():
            return
        await asyncio.sleep(0.005)
    raise AssertionError("condition not met")


def test_stream_specs_match_plan() -> None:
    assert [(spec.stream, spec.concurrency) for spec in STREAM_SPECS] == [
        ("mirro:ai-jobs", 2),
        ("mirro:voice-jobs", 1),
    ]
    assert all(spec.block_ms == 5000 for spec in STREAM_SPECS)
    assert all(spec.claim_interval == 30.0 for spec in STREAM_SPECS)
    assert all(spec.claim_idle_ms == 120_000 for spec in STREAM_SPECS)
    assert all(spec.group == "mirro-workers" for spec in STREAM_SPECS)
    assert all(spec.dead_letter_after == 3 for spec in STREAM_SPECS)
    assert VOICE_STREAM == "mirro:voice-jobs"


async def test_consumer_processes_and_acks() -> None:
    backend = FakeBackend()
    processor = FakeProcessor()
    backend.read_queue.append(("1-0", {"job_id": "j1"}))
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    await consumer.start()
    await wait_for(lambda: len(backend.ack_entries) == 1)
    await consumer.stop()
    assert backend.groups == [(AI_STREAM, GROUP)]
    assert processor.calls == ["j1"]
    assert backend.ack_entries == [(AI_STREAM, "1-0")]


async def test_consumer_records_stream_lag() -> None:
    backend = FakeBackend()
    backend.lag = 7
    processor = FakeProcessor()
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    await consumer.start()
    try:
        assert 'mirro_worker_stream_lag{stream="mirro:ai-jobs"} 7.0' in (
            generate_latest().decode()
        )
    finally:
        await consumer.stop()


async def test_consumer_does_not_ack_unacknowledged() -> None:
    backend = FakeBackend()
    processor = FakeProcessor(result=False)
    backend.read_queue.append(("1-0", {"job_id": "j1"}))
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    await consumer.start()
    await wait_for(lambda: len(processor.calls) == 1)
    await consumer.stop()
    assert backend.ack_entries == []


async def test_consumer_handles_errors() -> None:
    backend = FakeBackend()
    processor = FakeProcessor(error=RuntimeError("boom"))
    backend.read_queue.append(("1-0", {"job_id": "j1"}))
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    await consumer.start()
    await wait_for(lambda: len(processor.calls) == 1)
    await consumer.stop()
    assert backend.ack_entries == []

    backend = FakeBackend()
    processor = FakeProcessor()
    backend.read_queue.append(RuntimeError("read failed"))
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    await consumer.start()
    await wait_for(lambda: backend.read_count >= 1)
    await consumer.stop()
    assert processor.calls == []

    backend = FakeBackend()
    processor = FakeProcessor()
    backend.read_queue.append(("1-0", {"job_id": "j1"}))
    backend.ack_error = RuntimeError("ack failed")
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    await consumer.start()
    await wait_for(lambda: len(processor.calls) == 1)
    await consumer.stop()
    assert backend.ack_entries == []


async def test_consumer_missing_job_id_dead_letters() -> None:
    backend = FakeBackend()
    processor = FakeProcessor()
    backend.read_queue.append(("1-0", {}))
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    await consumer.start()
    await wait_for(lambda: len(backend.dead) == 1)
    await consumer.stop()
    assert backend.dead == [(DEAD_LETTER_STREAM, "", 10_000)]
    assert backend.ack_entries == [(AI_STREAM, "1-0")]
    assert processor.calls == []


async def test_consumer_reclaim_redelivers_and_dead_letters() -> None:
    backend = FakeBackend()
    processor = FakeProcessor()
    consumer = StreamConsumer(spec(stream=AI_STREAM), backend, "worker", processor)
    backend.claims = [("2-0", {"job_id": "j2"})]
    backend.counts["2-0"] = 1
    await consumer.reclaim_once()
    await consumer.stop(grace=1.0)
    assert processor.calls == ["j2"]
    assert backend.ack_entries == [(AI_STREAM, "2-0")]

    backend = FakeBackend()
    processor = FakeProcessor()
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    backend.claims = [("3-0", {"job_id": "j3"})]
    backend.counts["3-0"] = 3
    await consumer.reclaim_once()
    await consumer.stop(grace=1.0)
    assert processor.calls == []
    assert processor.fail_calls == ["j3"]
    assert backend.dead == [(DEAD_LETTER_STREAM, "j3", 10_000)]
    assert backend.ack_entries == [(AI_STREAM, "3-0")]

    backend = FakeBackend()
    processor = FakeProcessor()
    processor.fail_result = False
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    backend.claims = [("4-0", {"job_id": "j4"})]
    backend.counts["4-0"] = 3
    await consumer.reclaim_once()
    await consumer.stop(grace=1.0)
    assert backend.dead == [(DEAD_LETTER_STREAM, "j4", 10_000)]
    assert backend.ack_entries == []

    backend = FakeBackend()
    processor = FakeProcessor()
    processor.fail_error = RuntimeError("fail failed")
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    backend.claims = [("5-0", {"job_id": "j5"})]
    backend.counts["5-0"] = 3
    await consumer.reclaim_once()
    await consumer.stop(grace=1.0)
    assert backend.ack_entries == []


async def test_consumer_reclaim_errors() -> None:
    backend = FakeBackend()
    processor = FakeProcessor()
    consumer = StreamConsumer(spec(), backend, "worker", processor)
    backend.claim_error = RuntimeError("claim failed")
    await consumer.reclaim_once()
    backend.claim_error = None

    backend.claims = [("1-0", {"job_id": "j1"})]
    backend.count_error = RuntimeError("pending failed")
    await consumer.reclaim_once()
    backend.count_error = None

    backend.claims = [("2-0", {"job_id": "j2"})]
    backend.counts["2-0"] = 3
    backend.dead_error = RuntimeError("dead failed")
    await consumer.reclaim_once()
    await consumer.stop(grace=1.0)
    assert processor.fail_calls == []
    assert backend.ack_entries == []


async def test_consumer_concurrency_and_graceful_stop() -> None:
    backend = FakeBackend()
    processor = FakeProcessor()
    processor.block = True
    backend.read_queue.append(("1-0", {"job_id": "j1"}))
    backend.read_queue.append(("2-0", {"job_id": "j2"}))
    consumer = StreamConsumer(spec(concurrency=1), backend, "worker", processor)
    await consumer.start()
    await processor.started.wait()
    await wait_for(lambda: backend.read_count >= 1)
    stop_task = asyncio.create_task(consumer.stop(grace=1.0))
    await asyncio.sleep(0.02)
    assert not stop_task.done()
    assert processor.calls == ["j1"]
    processor.release.set()
    await stop_task
    assert [entry_id for _, entry_id in backend.ack_entries] == ["1-0", "2-0"]
    assert processor.calls == ["j1", "j2"]


def test_next_id_value() -> None:
    assert next_id_value({"next": "5-0"}) == "5-0"
    assert next_id_value([b"6-0", []]) == b"6-0"
    assert next_id_value(None) == "0-0"
