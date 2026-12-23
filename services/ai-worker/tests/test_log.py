from __future__ import annotations

import logging
from collections.abc import Iterator

import pytest
import structlog

from mirro_worker.log import NOISY_LOGGERS, configure_logging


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
