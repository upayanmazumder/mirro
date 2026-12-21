from __future__ import annotations

from prometheus_client import Counter, Gauge, Histogram

JOBS = Counter(
    "mirro_worker_jobs_total",
    "AI jobs processed by outcome.",
    ["kind", "outcome"],
)
JOB_DURATION = Histogram(
    "mirro_worker_job_duration_seconds",
    "AI job processing time in seconds.",
    ["kind"],
)
STREAM_MESSAGES = Counter(
    "mirro_worker_stream_messages_total",
    "Stream entries handled by result.",
    ["stream", "result"],
)
DEAD_LETTERS = Counter(
    "mirro_worker_dead_letters_total",
    "Stream entries moved to the dead-letter stream.",
    ["stream"],
)
JOBS_IN_PROGRESS = Gauge(
    "mirro_worker_jobs_in_progress",
    "AI jobs that are currently running.",
    ["stream"],
)


def record_job(kind: str, outcome: str, duration: float) -> None:
    JOBS.labels(kind=kind, outcome=outcome).inc()
    JOB_DURATION.labels(kind=kind).observe(duration)


def record_stream(stream: str, result: str, count: int = 1) -> None:
    STREAM_MESSAGES.labels(stream=stream, result=result).inc(count)


def record_dead_letter(stream: str) -> None:
    DEAD_LETTERS.labels(stream=stream).inc()
