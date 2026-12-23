from __future__ import annotations

import asyncio
import json
import math
import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol, cast

import numpy as np
from fastembed import TextEmbedding
from sklearn.cluster import AgglomerativeClustering  # pyright: ignore[reportMissingTypeStubs]  # sklearn ships no type stubs.
from sklearn.metrics import silhouette_score  # pyright: ignore[reportMissingTypeStubs, reportUnknownVariableType]  # sklearn ships no type stubs.

from mirro_worker.clients.board_sync import BoardSync, create_mutation, update_mutation
from mirro_worker.errors import WorkerError
from mirro_worker.features.base import (
    FeatureOutcome,
    changeset_from_response,
    guard_mutations,
    new_object_id,
    parse_string_list,
)
from mirro_worker.gen.internal_api import AiJob
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.layout.grid import Box, GridNote, layout_cluster
from mirro_worker.llm.agents import LlmAgents

MAX_THEMES = 8
MIN_CLUSTER_COUNT = 4
LABEL_TERMS = 3
LABEL_LIMIT = 40
WORD_RE = re.compile(r"[a-z0-9]+")
STICKY_TYPES = (
    sync_pb2.ObjectType.OBJECT_TYPE_UNSPECIFIED,
    sync_pb2.ObjectType.OBJECT_TYPE_STICKY,
    sync_pb2.ObjectType.OBJECT_TYPE_RECT,
    sync_pb2.ObjectType.OBJECT_TYPE_ELLIPSE,
    sync_pb2.ObjectType.OBJECT_TYPE_TEXT,
)


class Embedder(Protocol):
    def embed(self, texts: Sequence[str]) -> list[list[float]]: ...


# The image build downloads the default embedding model here and writes its name to
# MODEL_NAME_FILE. The model cache at /models starts empty on every worker start. A job
# that relied on it would download from Hugging Face and fail when the hub rate limits.
BUNDLED_MODEL_DIR = Path("/opt/models/fastembed")
MODEL_NAME_FILE = "model-name"


class FastembedEmbedder:
    def __init__(
        self,
        model_name: str,
        cache_dir: str,
        bundled_dir: Path = BUNDLED_MODEL_DIR,
    ) -> None:
        self._model_name = model_name
        self._cache_dir = cache_dir
        self._bundled_dir = bundled_dir
        self._model: TextEmbedding | None = None

    def _is_bundled(self) -> bool:
        try:
            name = (self._bundled_dir / MODEL_NAME_FILE).read_text().strip()
        except FileNotFoundError:
            return False
        return name == self._model_name

    def _load(self) -> TextEmbedding:
        if self._is_bundled():
            return TextEmbedding(
                model_name=self._model_name,
                cache_dir=str(self._bundled_dir),
                local_files_only=True,
            )
        return TextEmbedding(model_name=self._model_name, cache_dir=self._cache_dir)

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        if self._model is None:
            self._model = self._load()
        vectors = self._model.embed(list(texts))
        return [[float(value) for value in vector] for vector in vectors]


@dataclass(frozen=True, slots=True)
class ClusterNote:
    id: str
    text: str
    x: float
    y: float
    w: float
    h: float


@dataclass(frozen=True, slots=True)
class Theme:
    label: str
    notes: tuple[ClusterNote, ...]


@dataclass(frozen=True, slots=True)
class ClusterState:
    selection: Box
    themes: tuple[Theme, ...]


@dataclass(frozen=True, slots=True)
class FramePlan:
    id: str
    label: str
    x: float
    y: float
    w: float
    h: float


@dataclass(frozen=True, slots=True)
class NotePlan:
    id: str
    frame_id: str
    x: float
    y: float


@dataclass(frozen=True, slots=True)
class ClusterPlan:
    selected_ids: set[str]
    themes: tuple[Theme, ...]
    frames: tuple[FramePlan, ...]
    notes: tuple[NotePlan, ...]


def normalize_vectors(vectors: Sequence[Sequence[float]]) -> np.ndarray:
    matrix = np.asarray(vectors, dtype=np.float64)
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    safe = np.where(norms > 0.0, norms, 1.0)
    return matrix / safe


def cluster_vectors(vectors: Sequence[Sequence[float]]) -> list[int]:
    count = len(vectors)
    if count == 0:
        return []
    if count < MIN_CLUSTER_COUNT:
        return [0] * count
    matrix = normalize_vectors(vectors)
    best_labels: list[int] | None = None
    best_score = -math.inf
    max_k = min(MAX_THEMES, count - 1)
    for k in range(2, max_k + 1):
        model: Any = AgglomerativeClustering(
            n_clusters=k,
            metric="cosine",
            linkage="average",
        )
        raw_labels: Any = model.fit_predict(matrix)
        label_list = cast(list[Any], raw_labels.tolist())
        labels = [int(label) for label in label_list]
        if len(set(labels)) < 2:
            continue
        try:
            score = float(silhouette_score(matrix, labels, metric="cosine"))
        except ValueError:
            continue
        if score > best_score:
            best_score = score
            best_labels = labels
    if best_labels is None:
        return [0] * count
    return best_labels


def _tokens(text: str) -> list[str]:
    return [
        word
        for word in WORD_RE.findall(text.lower())
        if len(word) >= 3 and not word.isdigit()
    ]


def ctfidf_labels(clusters: Sequence[Sequence[str]]) -> list[str]:
    cluster_tokens = [
        [token for text in texts for token in _tokens(text)] for texts in clusters
    ]
    total_counts: Counter[str] = Counter()
    for tokens in cluster_tokens:
        total_counts.update(tokens)
    total_words = sum(total_counts.values())
    average_words = total_words / max(1, len(clusters))
    labels: list[str] = []
    for index, tokens in enumerate(cluster_tokens):
        counts = Counter(tokens)
        size = len(tokens)
        scored: list[tuple[float, str]] = []
        for term, frequency in counts.items():
            tf = frequency / size if size else 0.0
            idf = math.log(1.0 + average_words / max(1, total_counts[term]))
            scored.append((tf * idf, term))
        scored.sort(key=lambda item: (-item[0], item[1]))
        terms = [term for _, term in scored[:LABEL_TERMS]]
        label = " ".join(terms).title()[:LABEL_LIMIT] if terms else ""
        labels.append(label or f"Theme {index + 1}")
    return labels


class ClusterFeature:
    def __init__(
        self,
        agents: LlmAgents,
        board_sync: BoardSync,
        embedder: Embedder,
    ) -> None:
        self._agents = agents
        self._board_sync = board_sync
        self._embedder = embedder

    async def think(
        self,
        job: AiJob,
        objects: Sequence[sync_pb2.BoardObject],
    ) -> ClusterState:
        selected_ids = parse_string_list(job.input.get("object_ids"))
        by_id = {obj.id: obj for obj in objects}
        notes: list[ClusterNote] = []
        for object_id in selected_ids:
            obj = by_id.get(object_id)
            if obj is None or obj.type not in STICKY_TYPES:
                continue
            text = obj.text.strip()
            if not text:
                continue
            notes.append(
                ClusterNote(
                    id=obj.id,
                    text=text,
                    x=obj.x,
                    y=obj.y,
                    w=obj.w,
                    h=obj.h,
                )
            )
        if not notes:
            raise WorkerError("ai_output_invalid")
        vectors = await asyncio.to_thread(
            self._embedder.embed, [note.text for note in notes]
        )
        if len(vectors) != len(notes):
            raise WorkerError("internal_error")
        labels = cluster_vectors(vectors)
        grouped: dict[int, list[ClusterNote]] = {}
        for note, label in zip(notes, labels, strict=True):
            grouped.setdefault(label, []).append(note)
        clusters = list(grouped.values())
        themes = await self._label_themes(clusters)
        bounds = _selection_bounds(notes)
        return ClusterState(selection=bounds, themes=tuple(themes))

    async def _label_themes(
        self, clusters: Sequence[Sequence[ClusterNote]]
    ) -> list[Theme]:
        payload = {
            "clusters": [
                {"texts": [note.text for note in cluster]} for cluster in clusters
            ]
        }
        fallback = ctfidf_labels(
            [[note.text for note in cluster] for cluster in clusters]
        )
        labels = fallback
        try:
            output = await self._agents.cluster_labels(
                json.dumps(payload, ensure_ascii=False)
            )
            if len(output.labels) == len(clusters):
                labels = output.labels
        except WorkerError:
            labels = fallback
        return [
            Theme(label=label, notes=tuple(cluster))
            for cluster, label in zip(clusters, labels, strict=True)
        ]

    async def layout(self, job: AiJob, state: ClusterState) -> ClusterPlan:
        del job
        grid_clusters = [
            [GridNote(id=note.id, w=note.w, h=note.h) for note in theme.notes]
            for theme in state.themes
        ]
        layout = layout_cluster(
            state.selection,
            grid_clusters,
            [theme.label for theme in state.themes],
        )
        frame_ids = {frame.index: new_object_id() for frame in layout.frames}
        frames = tuple(
            FramePlan(
                id=frame_ids[frame.index],
                label=frame.label,
                x=frame.x,
                y=frame.y,
                w=frame.w,
                h=frame.h,
            )
            for frame in layout.frames
        )
        notes = tuple(
            NotePlan(
                id=slot.object_id,
                frame_id=frame_ids[slot.frame_index],
                x=slot.x,
                y=slot.y,
            )
            for slot in layout.notes
        )
        selected_ids = {note.id for theme in state.themes for note in theme.notes}
        return ClusterPlan(
            selected_ids=selected_ids,
            themes=state.themes,
            frames=frames,
            notes=notes,
        )

    async def apply(self, job: AiJob, plan: ClusterPlan) -> FeatureOutcome:
        mutations: list[sync_pb2.Mutation] = []
        for frame in plan.frames:
            mutations.append(
                create_mutation(
                    {
                        "id": frame.id,
                        "type": "frame",
                        "x": frame.x,
                        "y": frame.y,
                        "w": frame.w,
                        "h": frame.h,
                        "text": frame.label,
                    }
                )
            )
        for note in plan.notes:
            mutations.append(
                update_mutation(
                    note.id,
                    {"x": note.x, "y": note.y, "parent": note.frame_id},
                )
            )
        guard_mutations(mutations, allowed_update_ids=plan.selected_ids)
        response = await self._board_sync.apply_mutations(
            str(job.board_id),
            str(job.requested_by),
            f"ai:{job.id}",
            mutations,
        )
        result = {
            "themes": [
                {
                    "label": theme.label,
                    "object_ids": [note.id for note in theme.notes],
                }
                for theme in plan.themes
            ]
        }
        return FeatureOutcome(
            result=result,
            changeset=changeset_from_response(response),
        )


def _selection_bounds(notes: Sequence[ClusterNote]) -> Box:
    min_x = min(note.x for note in notes)
    min_y = min(note.y for note in notes)
    max_x = max(note.x + note.w for note in notes)
    max_y = max(note.y + note.h for note in notes)
    return Box(x=min_x, y=min_y, w=max_x - min_x, h=max_y - min_y)
