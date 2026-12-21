from __future__ import annotations

import asyncio

import httpx
import pytest

from mirro_worker.health import (
    CHECK_TIMEOUT,
    health_handler,
    metrics_handler,
)
from mirro_worker.http_server import HttpResponse, HttpServer, json_response, parse_addr
from mirro_worker.metrics import (
    record_dead_letter,
    record_job,
    record_stream,
    record_stream_lag,
)


def test_parse_addr() -> None:
    assert parse_addr(":8082") == ("0.0.0.0", 8082)
    assert parse_addr("127.0.0.1:9000") == ("127.0.0.1", 9000)
    with pytest.raises(ValueError, match="invalid listen address"):
        parse_addr("bad")


async def test_http_server_routes_and_errors() -> None:
    async def handler(path: str) -> HttpResponse:
        if path == "/ok":
            return json_response(200, '{"ok":true}')
        if path == "/boom":
            raise RuntimeError("boom")
        return json_response(404, '{"error":"not_found"}')

    server = HttpServer("127.0.0.1:0", handler, timeout=1.0)
    with pytest.raises(RuntimeError, match="not started"):
        _ = server.port
    await server.start()
    try:
        base = f"http://127.0.0.1:{server.port}"
        async with httpx.AsyncClient() as client:
            assert (await client.get(f"{base}/ok")).json() == {"ok": True}
            assert (await client.get(f"{base}/missing")).status_code == 404
            assert (await client.get(f"{base}/boom")).status_code == 500
            assert (await client.post(f"{base}/ok")).status_code == 405
            reader, writer = await asyncio.open_connection("127.0.0.1", server.port)
            writer.write(b"garbage\r\n\r\n")
            await writer.drain()
            line = await reader.readline()
            await reader.read()
            writer.close()
            await writer.wait_closed()
            assert line.startswith(b"HTTP/1.1 400")
    finally:
        await server.stop()
        await server.stop()


async def test_health_routes() -> None:
    state = {"ok": True}

    async def check() -> bool:
        return bool(state["ok"])

    server = HttpServer("127.0.0.1:0", health_handler([check]))
    await server.start()
    try:
        base = f"http://127.0.0.1:{server.port}"
        async with httpx.AsyncClient() as client:
            live = await client.get(f"{base}/health/live")
            assert live.status_code == 200
            assert live.json() == {"status": "ok"}
            ready = await client.get(f"{base}/health/ready")
            assert ready.status_code == 200
            state["ok"] = False
            not_ready = await client.get(f"{base}/health/ready")
            assert not_ready.status_code == 503
            assert not_ready.json() == {"status": "unavailable"}
            missing = await client.get(f"{base}/other")
            assert missing.status_code == 404
    finally:
        await server.stop()


async def test_health_check_failures_and_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def raises() -> bool:
        raise RuntimeError("down")

    async def slow() -> bool:
        await asyncio.sleep(0.2)
        return True

    monkeypatch.setattr("mirro_worker.health.CHECK_TIMEOUT", 0.01)
    server = HttpServer("127.0.0.1:0", health_handler([raises, slow]))
    assert CHECK_TIMEOUT == 3.0
    await server.start()
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(f"http://127.0.0.1:{server.port}/health/ready")
            assert response.status_code == 503
    finally:
        await server.stop()


async def test_metrics_routes() -> None:
    record_job("cluster", "succeeded", 0.5)
    record_stream("mirro:ai-jobs", "acked")
    record_dead_letter("mirro:ai-jobs")
    record_stream_lag("mirro:ai-jobs", 3)
    server = HttpServer("127.0.0.1:0", metrics_handler())
    await server.start()
    try:
        base = f"http://127.0.0.1:{server.port}"
        async with httpx.AsyncClient() as client:
            response = await client.get(f"{base}/metrics")
            assert response.status_code == 200
            assert "mirro_worker_jobs_total" in response.text
            assert "mirro_worker_dead_letters_total" in response.text
            assert "mirro_ai_jobs_total" in response.text
            assert "mirro_worker_stream_lag" in response.text
            missing = await client.get(f"{base}/other")
            assert missing.status_code == 404
    finally:
        await server.stop()
