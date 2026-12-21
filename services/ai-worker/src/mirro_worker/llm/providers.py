from __future__ import annotations

from pydantic_ai.models import Model
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.providers.google import GoogleProvider
from pydantic_ai.providers.openai import OpenAIProvider

from mirro_worker.config import (
    PROVIDER_FIXTURE,
    PROVIDER_GOOGLE,
    PROVIDER_OPENAI_COMPATIBLE,
    Config,
)
from mirro_worker.llm import fixtures


def build_model(config: Config) -> Model:
    if config.llm_provider == PROVIDER_FIXTURE:
        return FunctionModel(fixtures.respond, model_name="fixture")
    if config.llm_provider == PROVIDER_GOOGLE:
        provider = GoogleProvider(api_key=config.llm_api_key)
        return GoogleModel(config.llm_model, provider=provider)
    if config.llm_provider == PROVIDER_OPENAI_COMPATIBLE:
        provider = OpenAIProvider(
            base_url=config.llm_base_url,
            api_key=config.llm_api_key or "local",
        )
        return OpenAIChatModel(config.llm_model, provider=provider)
    raise ValueError(f"unsupported provider: {config.llm_provider}")
