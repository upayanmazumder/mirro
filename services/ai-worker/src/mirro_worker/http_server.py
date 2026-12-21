from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

REASONS = {
    200: "OK",
    400: "Bad Request",
    404: "Not Found",
    405: "Method Not Allowed",
    500: "Internal Server Error",
    503: "Service Unavailable",
}


@dataclass(frozen=True, slots=True)
class HttpResponse:
    status: int
    body: bytes
    content_type: str = "application/json"


RequestHandler = Callable[[str], Awaitable[HttpResponse]]


def json_response(status: int, payload: str) -> HttpResponse:
    return HttpResponse(status=status, body=payload.encode())


class HttpServer:
    def __init__(
        self, addr: str, handler: RequestHandler, *, timeout: float = 5.0
    ) -> None:
        self._addr = addr
        self._handler = handler
        self._timeout = timeout
        self._server: asyncio.Server | None = None

    @property
    def port(self) -> int:
        if self._server is None or not self._server.sockets:
            raise RuntimeError("server is not started")
        return int(self._server.sockets[0].getsockname()[1])

    async def start(self) -> None:
        host, port = parse_addr(self._addr)
        self._server = await asyncio.start_server(self._handle, host, port)

    async def stop(self) -> None:
        if self._server is None:
            return
        self._server.close()
        await self._server.wait_closed()
        self._server = None

    async def _handle(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        try:
            request_line = await asyncio.wait_for(reader.readline(), self._timeout)
            parts = request_line.decode("latin-1").strip().split()
            if len(parts) < 2:
                response = HttpResponse(400, b'{"error":"bad_request"}')
            else:
                response = await self._route(parts[0], parts[1])
            await self._write(writer, response)
        except TimeoutError, ConnectionError:
            pass
        finally:
            writer.close()
            await writer.wait_closed()

    async def _route(self, method: str, raw_path: str) -> HttpResponse:
        if method != "GET":
            return HttpResponse(405, b'{"error":"method_not_allowed"}')
        path = raw_path.split("?", 1)[0]
        try:
            return await self._handler(path)
        except Exception:
            return HttpResponse(500, b'{"error":"internal_error"}')

    async def _write(
        self, writer: asyncio.StreamWriter, response: HttpResponse
    ) -> None:
        reason = REASONS.get(response.status, "Unknown")
        header = (
            f"HTTP/1.1 {response.status} {reason}\r\n"
            f"Content-Type: {response.content_type}\r\n"
            f"Content-Length: {len(response.body)}\r\n"
            "Connection: close\r\n\r\n"
        ).encode()
        writer.write(header + response.body)
        await writer.drain()


def parse_addr(addr: str) -> tuple[str, int]:
    host, sep, port = addr.rpartition(":")
    if not sep or not port.isdigit():
        raise ValueError(f"invalid listen address: {addr}")
    # Pods and Compose bind the health server on all interfaces.
    return (host or "0.0.0.0", int(port))  # noqa: S104
