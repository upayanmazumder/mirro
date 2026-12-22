from __future__ import annotations

import asyncio
from typing import Any, Protocol, cast
from uuid import UUID

import httpx

from mirro_worker.errors import (
    InternalApiError,
    InternalApiTransportError,
    JobStateConflict,
)
from mirro_worker.gen.internal_api import (
    AiAuthor,
    AiJob,
    CompleteInput,
    FailInput,
    ProgressInput,
    Thread,
    ThreadInput,
)

RETRY_DELAYS = (1.0, 4.0)
PROBE_TIMEOUT = 3.0


class InternalApi(Protocol):
    async def start(self, job_id: UUID) -> AiJob: ...
    async def progress(self, job_id: UUID, progress: int, stage: str) -> AiJob: ...
    async def complete(
        self, job_id: UUID, result: dict[str, Any], changeset: dict[str, Any]
    ) -> AiJob: ...
    async def fail(self, job_id: UUID, code: str) -> AiJob: ...
    async def get_audio(self, job_id: UUID) -> tuple[bytes, str]: ...
    async def create_thread(self, board_id: UUID, thread: ThreadInput) -> Thread: ...
    async def delete_thread(self, thread_id: UUID) -> None: ...
    async def ai_author_id(self) -> UUID: ...
    async def probe(self) -> bool: ...
    async def close(self) -> None: ...


class HttpInternalApi:
    def __init__(
        self,
        base_url: str,
        token: str,
        *,
        client: httpx.AsyncClient | None = None,
        retry_delays: tuple[float, ...] = RETRY_DELAYS,
    ) -> None:
        self._client = client or httpx.AsyncClient(
            base_url=base_url,
            headers={"X-Mirro-Internal-Token": token},
            timeout=httpx.Timeout(10.0, connect=5.0),
        )
        self._retry_delays = retry_delays
        self._ai_author: UUID | None = None

    async def start(self, job_id: UUID) -> AiJob:
        response = await self._request("POST", f"/internal/ai-jobs/{job_id}/start")
        return AiJob.model_validate(response.json())

    async def progress(self, job_id: UUID, progress: int, stage: str) -> AiJob:
        body = ProgressInput(progress=progress, stage=stage).model_dump()
        response = await self._request(
            "POST", f"/internal/ai-jobs/{job_id}/progress", json=body
        )
        return AiJob.model_validate(response.json())

    async def complete(
        self, job_id: UUID, result: dict[str, Any], changeset: dict[str, Any]
    ) -> AiJob:
        body = CompleteInput(result=result, changeset=changeset).model_dump()
        response = await self._request(
            "POST", f"/internal/ai-jobs/{job_id}/complete", json=body
        )
        return AiJob.model_validate(response.json())

    async def fail(self, job_id: UUID, code: str) -> AiJob:
        body = FailInput.model_validate({"code": code}).model_dump()
        response = await self._request(
            "POST", f"/internal/ai-jobs/{job_id}/fail", json=body
        )
        return AiJob.model_validate(response.json())

    async def get_audio(self, job_id: UUID) -> tuple[bytes, str]:
        response = await self._request("GET", f"/internal/ai-jobs/{job_id}/audio")
        return response.content, response.headers.get("content-type", "audio/webm")

    async def create_thread(self, board_id: UUID, thread: ThreadInput) -> Thread:
        response = await self._request(
            "POST",
            f"/internal/boards/{board_id}/threads",
            json=thread.model_dump(),
        )
        return Thread.model_validate(response.json())

    async def delete_thread(self, thread_id: UUID) -> None:
        await self._request("DELETE", f"/internal/threads/{thread_id}")

    async def ai_author_id(self) -> UUID:
        """The system user that Mo's objects are credited to. It never changes."""
        if self._ai_author is None:
            response = await self._request("GET", "/internal/ai-author")
            self._ai_author = AiAuthor.model_validate(response.json()).id
        return self._ai_author

    async def probe(self) -> bool:
        # The internal listener has no health route. Any non-5xx answer
        # proves reachability.
        try:
            response = await self._client.get("/", timeout=PROBE_TIMEOUT)
        except httpx.HTTPError:
            return False
        return response.status_code < 500

    async def close(self) -> None:
        await self._client.aclose()

    async def _request(
        self,
        method: str,
        path: str,
        *,
        json: dict[str, Any] | None = None,
    ) -> httpx.Response:
        attempts = len(self._retry_delays) + 1
        for attempt in range(attempts):
            try:
                response = await self._client.request(method, path, json=json)
            except httpx.TransportError as exc:
                if attempt + 1 >= attempts:
                    raise InternalApiTransportError(str(exc)) from exc
                await asyncio.sleep(self._retry_delays[attempt])
                continue
            return self._check(response)
        raise InternalApiTransportError("request failed")

    @staticmethod
    def _check(response: httpx.Response) -> httpx.Response:
        if response.is_success:
            return response
        code = _error_code(response)
        if response.status_code == 409:
            raise JobStateConflict(code)
        raise InternalApiError(response.status_code, code)


def _error_code(response: httpx.Response) -> str:
    try:
        body = response.json()
    except ValueError:
        return "invalid_response"
    if isinstance(body, dict):
        payload = cast(dict[str, Any], body)
        error = payload.get("error")
        if isinstance(error, dict):
            code = cast(dict[str, Any], error).get("code")
            if isinstance(code, str):
                return code
    return "invalid_response"
