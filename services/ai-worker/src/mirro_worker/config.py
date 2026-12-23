from __future__ import annotations

from collections.abc import Mapping
from contextvars import ContextVar
from os import environ as process_environ
from typing import Any

from pydantic import Field, ValidationError, ValidationInfo, field_validator
from pydantic_settings import (
    BaseSettings,
    EnvSettingsSource,
    PydanticBaseSettingsSource,
    SettingsConfigDict,
)

ENV_PREFIX = "MIRRO_"
HEALTH_ADDR = ":8082"
PROVIDER_FIXTURE = "fixture"
PROVIDER_GOOGLE = "google"
PROVIDER_OPENAI_COMPATIBLE = "openai-compatible"
PROVIDERS = (PROVIDER_FIXTURE, PROVIDER_GOOGLE, PROVIDER_OPENAI_COMPATIBLE)
# The health probe address is a constant, so the environment never sets it.
NOT_FROM_ENV = frozenset({"health_addr"})


class ConfigError(ValueError):
    pass


# Set by Config.from_env so that a given mapping replaces the process environment.
_environ: ContextVar[Mapping[str, str] | None] = ContextVar("environ", default=None)


class _EnvSource(EnvSettingsSource):
    """Reads MIRRO_ variables from the process environment or `_environ`.

    Values are stripped and blank values count as unset.
    """

    def _load_env_vars(self) -> Mapping[str, str | None]:
        override = _environ.get()
        source = process_environ if override is None else override
        values: dict[str, str | None] = {}
        for name, value in source.items():
            key = name.lower()
            stripped = value.strip()
            if stripped and key.removeprefix(ENV_PREFIX.lower()) not in NOT_FROM_ENV:
                values[key] = stripped
        return values


class Config(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix=ENV_PREFIX, frozen=True, str_strip_whitespace=True
    )

    # Field order is the order of the checks, so the first error is the first
    # failed check. The provider rules need the three llm_* fields before it.
    env: str = "development"
    log_level: str = "info"
    llm_model: str = ""
    llm_api_key: str = ""
    llm_base_url: str = ""
    llm_provider: str = Field(min_length=1)
    api_internal_url: str = Field(min_length=1)
    valkey_url: str = Field(min_length=1)
    internal_token: str = Field(min_length=1)
    sync_grpc_addr: str = Field(min_length=1)
    worker_consumer: str = Field(min_length=1)
    metrics_addr: str = Field(min_length=1)
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    whisper_model: str = "base.en"
    model_cache_dir: str = "/models"
    health_addr: str = HEALTH_ADDR

    @classmethod
    def settings_customise_sources(
        cls,
        settings_cls: type[BaseSettings],
        init_settings: PydanticBaseSettingsSource,
        env_settings: PydanticBaseSettingsSource,
        dotenv_settings: PydanticBaseSettingsSource,
        file_secret_settings: PydanticBaseSettingsSource,
    ) -> tuple[PydanticBaseSettingsSource, ...]:
        return (init_settings, _EnvSource(settings_cls))

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> Config:
        """Load the settings. A mapping replaces the process environment."""
        token = _environ.set(environ)
        try:
            return cls()  # pyright: ignore[reportCallIssue]
        except ValidationError as error:
            raise ConfigError(_first_message(error)) from error
        finally:
            _environ.reset(token)

    @field_validator("env")
    @classmethod
    def _check_env(cls, value: str) -> str:
        if value not in ("development", "production"):
            raise ConfigError("MIRRO_ENV must be development or production")
        return value

    @field_validator("log_level")
    @classmethod
    def _lower_log_level(cls, value: str) -> str:
        return value.lower()

    @field_validator("llm_provider")
    @classmethod
    def _check_provider(cls, value: str, info: ValidationInfo) -> str:
        data: dict[str, Any] = info.data
        validate_provider(
            value, data["llm_model"], data["llm_api_key"], data["llm_base_url"]
        )
        return value

    @field_validator("api_internal_url")
    @classmethod
    def _check_api_internal_url(cls, value: str) -> str:
        value = value.rstrip("/")
        if not value.startswith(("http://", "https://")):
            raise ConfigError("MIRRO_API_INTERNAL_URL must be an HTTP URL")
        return value


def _first_message(error: ValidationError) -> str:
    first = error.errors()[0]
    cause = first.get("ctx", {}).get("error")
    if isinstance(cause, ConfigError):
        return str(cause)
    return f"{ENV_PREFIX}{first['loc'][0]!s}".upper() + " is required"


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
