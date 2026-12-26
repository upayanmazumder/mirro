from __future__ import annotations

import pytest

from conftest import make_config
from mirro_worker.config import HEALTH_ADDR, Config, ConfigError, validate_provider
from mirro_worker.errors import (
    BoardSyncError,
    InternalApiError,
    JobCanceled,
    JobStateConflict,
    WorkerError,
)

ENV_BASE = {
    "MIRRO_VALKEY_URL": "redis://valkey:6379",
    "MIRRO_API_INTERNAL_URL": "http://api:8081/",
    "MIRRO_INTERNAL_TOKEN": "secret",
    "MIRRO_SYNC_GRPC_ADDR": "sync:50051",
    "MIRRO_LLM_PROVIDER": "fixture",
    "MIRRO_LLM_MODEL": "fixture",
    "MIRRO_WORKER_CONSUMER": "worker-1",
    "MIRRO_METRICS_ADDR": ":9090",
}


def test_config_fixture_defaults() -> None:
    config = Config.from_env(ENV_BASE)
    assert config.env == "development"
    assert config.api_internal_url == "http://api:8081"
    assert config.health_addr == HEALTH_ADDR
    assert config.llm_api_key == ""
    assert config.embedding_model == "BAAI/bge-small-en-v1.5"
    assert config.whisper_model == "base.en"
    assert config.model_cache_dir == "/models"
    assert config.log_level == "info"


def test_config_google_and_openai_validation() -> None:
    google = dict(ENV_BASE)
    google.update(
        {
            "MIRRO_ENV": "production",
            "MIRRO_LLM_PROVIDER": "google",
            "MIRRO_LLM_MODEL": "gemini-2.5-flash",
            "MIRRO_LLM_API_KEY": "key",
            "MIRRO_LOG_LEVEL": "debug",
        }
    )
    config = Config.from_env(google)
    assert config.env == "production"
    assert config.log_level == "debug"
    openai = dict(ENV_BASE)
    openai.update(
        {
            "MIRRO_LLM_PROVIDER": "openai-compatible",
            "MIRRO_LLM_MODEL": "qwen2.5:3b",
            "MIRRO_LLM_BASE_URL": "http://ollama:11434/v1",
        }
    )
    assert Config.from_env(openai).llm_base_url == "http://ollama:11434/v1"


@pytest.mark.parametrize(
    "missing",
    [
        "MIRRO_VALKEY_URL",
        "MIRRO_API_INTERNAL_URL",
        "MIRRO_INTERNAL_TOKEN",
        "MIRRO_SYNC_GRPC_ADDR",
        "MIRRO_LLM_PROVIDER",
        "MIRRO_WORKER_CONSUMER",
        "MIRRO_METRICS_ADDR",
    ],
)
def test_config_requires_variables(missing: str) -> None:
    env = dict(ENV_BASE)
    del env[missing]
    with pytest.raises(ConfigError, match=missing):
        Config.from_env(env)


def test_config_rejects_invalid_values() -> None:
    env = dict(ENV_BASE, MIRRO_ENV="staging")
    with pytest.raises(ConfigError, match="MIRRO_ENV"):
        Config.from_env(env)
    env = dict(ENV_BASE, MIRRO_LLM_PROVIDER="bogus")
    with pytest.raises(ConfigError, match="MIRRO_LLM_PROVIDER"):
        Config.from_env(env)
    env = dict(ENV_BASE, MIRRO_API_INTERNAL_URL="api:8081")
    with pytest.raises(ConfigError, match="MIRRO_API_INTERNAL_URL"):
        Config.from_env(env)
    with pytest.raises(ConfigError, match="MIRRO_LLM_MODEL"):
        validate_provider("google", "", "key", "")
    with pytest.raises(ConfigError, match="MIRRO_LLM_API_KEY"):
        validate_provider("google", "model", "", "")
    with pytest.raises(ConfigError, match="MIRRO_LLM_MODEL"):
        validate_provider("openai-compatible", "", "", "http://host")
    with pytest.raises(ConfigError, match="MIRRO_LLM_BASE_URL"):
        validate_provider("openai-compatible", "model", "", "")
    with pytest.raises(ConfigError, match="HTTP URL"):
        validate_provider("openai-compatible", "model", "", "ftp://host")
    with pytest.raises(ConfigError, match="MIRRO_LLM_PROVIDER"):
        validate_provider("other", "model", "", "")


def test_config_uses_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for key, value in ENV_BASE.items():
        monkeypatch.setenv(key, value)
    assert Config.from_env().worker_consumer == "worker-1"


def test_config_blank_optional_values_use_defaults() -> None:
    env = dict(
        ENV_BASE,
        MIRRO_ENV="  ",
        MIRRO_LOG_LEVEL="",
        MIRRO_WHISPER_MODEL=" \t",
        MIRRO_MODEL_CACHE_DIR="  ",
        MIRRO_LLM_API_KEY="  ",
    )
    config = Config.from_env(env)
    assert config.env == "development"
    assert config.log_level == "info"
    assert config.whisper_model == "base.en"
    assert config.model_cache_dir == "/models"
    assert config.llm_api_key == ""


def test_config_blank_required_value_is_missing() -> None:
    with pytest.raises(ConfigError, match="MIRRO_INTERNAL_TOKEN is required"):
        Config.from_env(dict(ENV_BASE, MIRRO_INTERNAL_TOKEN="  "))


def test_config_reports_first_failed_check() -> None:
    env = dict(ENV_BASE, MIRRO_LLM_PROVIDER="google", MIRRO_LLM_MODEL="m")
    env.update(MIRRO_API_INTERNAL_URL="api", MIRRO_INTERNAL_TOKEN="")
    with pytest.raises(ConfigError, match="MIRRO_LLM_API_KEY"):
        Config.from_env(env)


def test_config_ignores_health_addr_variable() -> None:
    assert Config.from_env(dict(ENV_BASE, MIRRO_HEALTH_ADDR=":1")).health_addr == (
        HEALTH_ADDR
    )


def test_config_mapping_ignores_process_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MIRRO_WORKER_CONSUMER", "from-process")
    monkeypatch.setenv("MIRRO_WHISPER_MODEL", "from-process")
    config = Config.from_env(ENV_BASE)
    assert config.worker_consumer == "worker-1"
    assert config.whisper_model == "base.en"
    env = dict(ENV_BASE)
    del env["MIRRO_WORKER_CONSUMER"]
    with pytest.raises(ConfigError, match="MIRRO_WORKER_CONSUMER"):
        Config.from_env(env)


def test_worker_error_validates_code() -> None:
    error = WorkerError("ai_output_invalid")
    assert error.code == "ai_output_invalid"
    with pytest.raises(ValueError, match="unknown error code"):
        WorkerError("not_a_code")


def test_marker_errors() -> None:
    assert (
        str(InternalApiError(500, "internal_error"))
        == "internal API returned 500 (internal_error)"
    )
    assert str(BoardSyncError("board_not_found")) == "board_not_found"
    assert isinstance(JobCanceled(), Exception)
    assert isinstance(JobStateConflict(), Exception)
    assert make_config().worker_consumer == "worker-test"
