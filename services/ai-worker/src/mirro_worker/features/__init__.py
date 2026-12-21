from __future__ import annotations

from typing import Any

from mirro_worker.clients.board_sync import BoardSync
from mirro_worker.clients.internal_api import InternalApi
from mirro_worker.features.base import Feature
from mirro_worker.features.cluster import ClusterFeature, Embedder, FastembedEmbedder
from mirro_worker.features.diagram import DiagramFeature
from mirro_worker.features.summary import SummaryFeature
from mirro_worker.layout.graphviz import DotRunner
from mirro_worker.llm.agents import LlmAgents

DEFAULT_EMBEDDING_MODEL = "BAAI/bge-small-en-v1.5"
DEFAULT_MODEL_CACHE_DIR = "/models"


def build_features(
    agents: LlmAgents,
    internal_api: InternalApi,
    board_sync: BoardSync,
    *,
    embedder: Embedder | None = None,
    dot_runner: DotRunner | None = None,
) -> dict[str, Feature[Any, Any]]:
    del internal_api
    cluster_embedder = embedder or FastembedEmbedder(
        DEFAULT_EMBEDDING_MODEL,
        DEFAULT_MODEL_CACHE_DIR,
    )
    return {
        "cluster": ClusterFeature(agents, board_sync, cluster_embedder),
        "diagram": DiagramFeature(agents, board_sync, dot_runner),
        "summary": SummaryFeature(agents, board_sync),
    }
