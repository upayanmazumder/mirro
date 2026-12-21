from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

HEALTH_ADDR = ":8082"
PROVIDER_FIXTURE = "fixture"
PROVIDER_GOOGLE = "google"
PROVIDER_OPENAI_COMPATIBLE = "openai-compatible"
PROVIDERS = (PROVIDER_FIXTURE, PROVIDER_GOOGLE, PROVIDER_OPENAI_COMPATIBLE)


class ConfigError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class Config:
    env: str
    log_level: str
    valkey_url: str
    api_internal_url: str
    internal_token: str
    sync_grpc_addr: str
    llm_provider: str
    llm_model: str
    llm_api_key: str
    llm_base_url: str
    embedding_model: str
    whisper_model: str
    worker_consumer: str
    model_cache_dir: str
    metrics_addr: str
    health_addr: str

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> Config:
        source = os.environ if environ is None else environ

        def required(name: str) -> str:
            value = source.get(name, "").strip()
            if not value:
                raise ConfigError(f"{name} is required")
            return value

        def optional(name: str, default: str) -> str:
            value = source.get(name)
            return default if value is None or not value.strip() else value.strip()

        env = optional("MIRRO_ENV", "development")
        if env not in ("development", "production"):
            raise ConfigError("MIRRO_ENV must be development or production")
        provider = required("MIRRO_LLM_PROVIDER")
        if provider not in PROVIDERS:
            raise ConfigError(
                f"MIRRO_LLM_PROVIDER must be one of {', '.join(PROVIDERS)}"
            )
        model = optional("MIRRO_LLM_MODEL", "")
        api_key = optional("MIRRO_LLM_API_KEY", "")
        base_url = optional("MIRRO_LLM_BASE_URL", "")
        validate_provider(provider, model, api_key, base_url)
        api_internal_url = required("MIRRO_API_INTERNAL_URL").rstrip("/")
        if not api_internal_url.startswith(("http://", "https://")):
            raise ConfigError("MIRRO_API_INTERNAL_URL must be an HTTP URL")
        return cls(
            env=env,
            log_level=optional("MIRRO_LOG_LEVEL", "info").lower(),
            valkey_url=required("MIRRO_VALKEY_URL"),
            api_internal_url=api_internal_url,
            internal_token=required("MIRRO_INTERNAL_TOKEN"),
            sync_grpc_addr=required("MIRRO_SYNC_GRPC_ADDR"),
            llm_provider=provider,
            llm_model=model,
            llm_api_key=api_key,
            llm_base_url=base_url,
            embedding_model=optional("MIRRO_EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5"),
            whisper_model=optional("MIRRO_WHISPER_MODEL", "base.en"),
            worker_consumer=required("MIRRO_WORKER_CONSUMER"),
            model_cache_dir=optional("MIRRO_MODEL_CACHE_DIR", "/models"),
            metrics_addr=required("MIRRO_METRICS_ADDR"),
            health_addr=HEALTH_ADDR,
        )


def validate_provider(provider: str, model: str, api_key: str, base_url: str) -> None:
    if provider == PROVIDER_GOOGLE:
        if not model:
            raise ConfigError("MIRRO_LLM_MODEL is required for the google provider")
        if not api_key:
            raise ConfigError("MIRRO_LLM_API_KEY is required for the google provider")
    elif provider == PROVIDER_OPENAI_COMPATIBLE:
        if not model:
            raise ConfigError(
                "MIRRO_LLM_MODEL is required for the openai-compatible provider"
            )
        if not base_url:
            raise ConfigError(
                "MIRRO_LLM_BASE_URL is required for the openai-compatible provider"
            )
        if not base_url.startswith(("http://", "https://")):
            raise ConfigError("MIRRO_LLM_BASE_URL must be an HTTP URL")
    elif provider not in PROVIDERS:
        raise ConfigError(f"MIRRO_LLM_PROVIDER must be one of {', '.join(PROVIDERS)}")
