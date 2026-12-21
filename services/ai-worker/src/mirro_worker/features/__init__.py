from __future__ import annotations

from typing import Any

from mirro_worker.clients.board_sync import BoardSync
from mirro_worker.clients.internal_api import InternalApi
from mirro_worker.features.base import Feature
from mirro_worker.llm.agents import LlmAgents


def build_features(
    agents: LlmAgents,
    internal_api: InternalApi,
    board_sync: BoardSync,
) -> dict[str, Feature[Any, Any]]:
    return {}
