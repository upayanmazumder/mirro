from __future__ import annotations

from mirro_worker.gen.errors import ERRORS


class WorkerError(Exception):
    def __init__(self, code: str, *, cause: Exception | None = None) -> None:
        if code not in ERRORS:
            raise ValueError(f"unknown error code: {code}")
        super().__init__(code)
        self.code = code
        self.cause = cause


class JobStateConflict(Exception):
    pass


class JobCanceled(Exception):
    pass


class InternalApiError(Exception):
    def __init__(self, status: int, code: str) -> None:
        super().__init__(f"internal API returned {status} ({code})")
        self.status = status
        self.code = code


class InternalApiTransportError(Exception):
    pass


class BoardSyncError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code
