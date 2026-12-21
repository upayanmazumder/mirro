from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from mirro_worker.config import Config
from mirro_worker.gen.internal_api import AiJob

JOB_ID = UUID("018f0000-0000-7000-8000-000000000001")
BOARD_ID = UUID("018f0000-0000-7000-8000-000000000002")
USER_ID = UUID("018f0000-0000-7000-8000-000000000003")
NOW = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)


def make_config(**overrides: Any) -> Config:
    base = Config(
        env="development",
        log_level="info",
        valkey_url="redis://localhost:6379",
        api_internal_url="http://api:8081",
        internal_token="secret",
        sync_grpc_addr="sync:50051",
        llm_provider="fixture",
        llm_model="fixture",
        llm_api_key="",
        llm_base_url="",
        embedding_model="BAAI/bge-small-en-v1.5",
        whisper_model="base.en",
        worker_consumer="worker-test",
        model_cache_dir="/models",
        metrics_addr="127.0.0.1:0",
        health_addr="127.0.0.1:0",
    )
    return replace(base, **overrides)


def job_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "id": str(JOB_ID),
        "board_id": str(BOARD_ID),
        "kind": "cluster",
        "status": "running",
        "progress": 0,
        "stage": "",
        "input": {"object_ids": ["a", "b"]},
        "result": None,
        "changeset": None,
        "error": None,
        "attempts": 0,
        "requested_by": str(USER_ID),
        "created_at": NOW.isoformat(),
        "started_at": NOW.isoformat(),
        "finished_at": None,
    }
    payload.update(overrides)
    return payload


def make_job(**overrides: Any) -> AiJob:
    return AiJob.model_validate(job_payload(**overrides))
