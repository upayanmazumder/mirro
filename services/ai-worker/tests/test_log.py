from __future__ import annotations

import logging
from collections.abc import Iterator

import httpx2
import pytest
import structlog

from mirro_worker.log import NOISY_LOGGERS, configure_logging


class Capture(logging.Handler):
    def __init__(self) -> None:
        super().__init__(logging.DEBUG)
        self.messages: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.messages.append(record.getMessage())


@pytest.fixture
def restore_logging() -> Iterator[None]:
    saved = {name: logging.getLogger(name).level for name in NOISY_LOGGERS}
    yield
    for name, level in saved.items():
        logging.getLogger(name).setLevel(level)
    structlog.reset_defaults()


@pytest.mark.parametrize("name", NOISY_LOGGERS)
@pytest.mark.parametrize("level", ["info", "debug"])
@pytest.mark.usefixtures("restore_logging")
def test_http_client_loggers_keep_warnings_only(name: str, level: str) -> None:
    configure_logging(level)

    logger = logging.getLogger(name)
    assert not logger.isEnabledFor(logging.INFO)
    assert logger.isEnabledFor(logging.WARNING)


@pytest.mark.usefixtures("restore_logging")
def test_httpx2_request_writes_no_log_record() -> None:
    root = logging.getLogger()
    saved_level = root.level
    capture = Capture()
    root.addHandler(capture)
    try:
        configure_logging("info")
        root.setLevel(logging.INFO)
        transport = httpx2.MockTransport(lambda request: httpx2.Response(200))
        with httpx2.Client(transport=transport) as client:
            client.get("https://api.example.test/v1/chat/completions")
    finally:
        root.removeHandler(capture)
        root.setLevel(saved_level)

    assert not [m for m in capture.messages if "HTTP Request" in m]
