from __future__ import annotations

from typing import Any
from uuid import UUID

import httpx
import pytest
import respx

from conftest import BOARD_ID, JOB_ID, NOW, job_payload
from mirro_worker.clients.internal_api import RETRY_DELAYS, HttpInternalApi
from mirro_worker.errors import (
    InternalApiError,
    InternalApiTransportError,
    JobStateConflict,
)
from mirro_worker.gen.internal_api import ThreadInput

THREAD_ID = UUID("018f0000-0000-7000-8000-000000000004")


def thread_payload() -> dict[str, Any]:
    author_id = "018f0000-0000-7000-8000-000000000005"
    return {
        "id": str(THREAD_ID),
        "board_id": str(BOARD_ID),
        "object_id": None,
        "anchor_x": 10.0,
        "anchor_y": 20.0,
        "resolved_at": None,
        "created_by": author_id,
        "author": {"id": author_id, "name": "Mirro AI", "avatar_url": None},
        "created_at": NOW.isoformat(),
        "comments": [],
    }


async def test_start_progress_complete_fail() -> None:
    assert RETRY_DELAYS == (1.0, 4.0)
    api = HttpInternalApi("http://api:8081", "secret", retry_delays=(0.0, 0.0))
    job = job_payload()
    seen_headers: dict[str, str] = {}

    def start_handler(request: httpx.Request) -> httpx.Response:
        seen_headers.update(request.headers)
        return httpx.Response(200, json=job)

    with respx.mock(assert_all_called=False, base_url="http://api:8081") as router:
        router.post(f"/internal/ai-jobs/{JOB_ID}/start").mock(side_effect=start_handler)
        router.post(f"/internal/ai-jobs/{JOB_ID}/progress").mock(
            return_value=httpx.Response(
                200, json=job_payload(progress=10, stage="Reading board")
            )
        )
        router.post(f"/internal/ai-jobs/{JOB_ID}/complete").mock(
            return_value=httpx.Response(200, json=job_payload(status="succeeded"))
        )
        router.post(f"/internal/ai-jobs/{JOB_ID}/fail").mock(
            return_value=httpx.Response(200, json=job_payload(status="failed"))
        )
        started = await api.start(JOB_ID)
        assert started.id == JOB_ID
        progressed = await api.progress(JOB_ID, 10, "Reading board")
        assert progressed.progress == 10
        completed = await api.complete(JOB_ID, {"summary": "x"}, {"created": []})
        assert completed.status.root == "succeeded"
        failed = await api.fail(JOB_ID, "ai_output_invalid")
        assert failed.status.root == "failed"
        assert seen_headers["x-mirro-internal-token"] == "secret"
    await api.close()


async def test_audio_threads_and_probe() -> None:
    api = HttpInternalApi("http://api:8081", "secret", retry_delays=(0.0, 0.0))
    with respx.mock(assert_all_called=False, base_url="http://api:8081") as router:
        router.get(f"/internal/ai-jobs/{JOB_ID}/audio").mock(
            return_value=httpx.Response(
                200, content=b"audio", headers={"content-type": "audio/webm"}
            )
        )
        router.post(f"/internal/boards/{BOARD_ID}/threads").mock(
            return_value=httpx.Response(201, json=thread_payload())
        )
        router.delete(f"/internal/threads/{THREAD_ID}").mock(
            return_value=httpx.Response(204)
        )
        router.get("/").mock(return_value=httpx.Response(404))
        content, content_type = await api.get_audio(JOB_ID)
        assert content == b"audio"
        assert content_type == "audio/webm"
        thread = await api.create_thread(
            BOARD_ID, ThreadInput(anchor_x=10.0, anchor_y=20.0, body="hello")
        )
        assert thread.id == THREAD_ID
        await api.delete_thread(THREAD_ID)
        assert await api.probe() is True
    await api.close()


async def test_ai_author_is_fetched_once() -> None:
    api = HttpInternalApi("http://api:8081", "secret", retry_delays=(0.0,))
    with respx.mock(base_url="http://api:8081") as router:
        route = router.get("/internal/ai-author").mock(
            return_value=httpx.Response(
                200, json={"id": "018f0000-0000-7000-8000-0000000000a1"}
            )
        )
        first = await api.ai_author_id()
        assert await api.ai_author_id() == first
        assert str(first) == "018f0000-0000-7000-8000-0000000000a1"
        assert route.call_count == 1
    await api.close()


async def test_error_mapping() -> None:
    api = HttpInternalApi("http://api:8081", "secret", retry_delays=(0.0, 0.0))
    with respx.mock(assert_all_called=False, base_url="http://api:8081") as router:
        router.post(f"/internal/ai-jobs/{JOB_ID}/start").mock(
            return_value=httpx.Response(
                409, json={"error": {"code": "ai_job_state_conflict"}}
            )
        )
        router.post(f"/internal/ai-jobs/{JOB_ID}/progress").mock(
            return_value=httpx.Response(500, json={"error": {"code": "internal_error"}})
        )
        router.post(f"/internal/ai-jobs/{JOB_ID}/complete").mock(
            return_value=httpx.Response(500, text="not json")
        )
        router.get("/").mock(return_value=httpx.Response(503))
        with pytest.raises(JobStateConflict, match="ai_job_state_conflict"):
            await api.start(JOB_ID)
        with pytest.raises(InternalApiError) as error:
            await api.progress(JOB_ID, 10, "Reading board")
        assert error.value.status == 500
        assert error.value.code == "internal_error"
        with pytest.raises(InternalApiError) as invalid:
            await api.complete(JOB_ID, {}, {})
        assert invalid.value.code == "invalid_response"
        assert await api.probe() is False
        router.get("/").mock(side_effect=httpx.ConnectError("down"))
        assert await api.probe() is False
    await api.close()


async def test_transport_retries_twice_then_succeeds() -> None:
    api = HttpInternalApi("http://api:8081", "secret", retry_delays=(0.0, 0.0))
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        if calls["count"] < 3:
            raise httpx.ConnectError("refused", request=request)
        return httpx.Response(200, json=job_payload())

    transport = httpx.MockTransport(handler)
    client = httpx.AsyncClient(base_url="http://api:8081", transport=transport)
    retrying = HttpInternalApi(
        "http://api:8081", "secret", client=client, retry_delays=(0.0, 0.0)
    )
    job = await retrying.start(JOB_ID)
    assert job.id == JOB_ID
    assert calls["count"] == 3
    await retrying.close()
    await api.close()


async def test_transport_retries_exhausted() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timeout", request=request)

    transport = httpx.MockTransport(handler)
    client = httpx.AsyncClient(base_url="http://api:8081", transport=transport)
    api = HttpInternalApi(
        "http://api:8081", "secret", client=client, retry_delays=(0.0,)
    )
    with pytest.raises(InternalApiTransportError):
        await api.start(JOB_ID)
