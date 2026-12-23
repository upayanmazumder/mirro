from __future__ import annotations

import logging

import structlog

LEVELS = {
    "debug": logging.DEBUG,
    "info": logging.INFO,
    "warning": logging.WARNING,
    "error": logging.ERROR,
}

NOISY_LOGGERS = ("httpx", "httpcore", "httpx2", "httpcore2")


def configure_logging(level: str) -> None:
    logging.basicConfig(level=LEVELS.get(level, logging.INFO), format="%(message)s")
    # httpx and httpx2 (the OpenAI SDK client) log one plain-text INFO line per request.
    # httpcore and httpcore2 are their transports. Warnings and errors still pass.
    for name in NOISY_LOGGERS:
        logging.getLogger(name).setLevel(logging.WARNING)
    structlog.configure(
        processors=[
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(
            LEVELS.get(level, logging.INFO)
        ),
        cache_logger_on_first_use=True,
    )
