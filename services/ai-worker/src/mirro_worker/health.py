from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable

from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

from mirro_worker.http_server import HttpResponse, RequestHandler, json_response

HealthCheck = Callable[[], Awaitable[bool]]
CHECK_TIMEOUT = 3.0


def health_handler(checks: list[HealthCheck]) -> RequestHandler:
    async def handle(path: str) -> HttpResponse:
        if path == "/health/live":
            return json_response(200, '{"status":"ok"}')
        if path == "/health/ready":
            results = await asyncio.gather(*(_safe_check(check) for check in checks))
            if all(results):
                return json_response(200, '{"status":"ok"}')
            return json_response(503, '{"status":"unavailable"}')
        return json_response(404, '{"error":"not_found"}')

    return handle


def metrics_handler() -> RequestHandler:
    async def handle(path: str) -> HttpResponse:
        if path == "/metrics":
            return HttpResponse(200, generate_latest(), CONTENT_TYPE_LATEST)
        return json_response(404, '{"error":"not_found"}')

    return handle


async def _safe_check(check: HealthCheck) -> bool:
    try:
        return await asyncio.wait_for(check(), CHECK_TIMEOUT)
    except Exception:
        return False
