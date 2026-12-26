from __future__ import annotations

import json
from pathlib import Path
from typing import Any, cast

import httpx
import pytest
from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    SystemPromptPart,
    ToolCallPart,
    UserPromptPart,
)
from pydantic_ai.models.function import AgentInfo, FunctionModel

from conftest import BOARD_ID, JOB_ID, USER_ID, make_config, make_job
from feature_fakes import FakeBoardSync, FakeEmbedder, FakeInternalApi, make_runner
from mirro_worker.features import build_features, cluster
from mirro_worker.features.cluster import (
    ClusterFeature,
    cluster_vectors,
    ctfidf_labels,
    normalize_vectors,
)
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.layout.grid import Box, GridNote, layout_cluster
from mirro_worker.llm.agents import AgentRunner, build_agent_set
from mirro_worker.llm.providers import build_model


def note(
    object_id: str,
    text: str,
    *,
    x: float = 0.0,
    y: float = 0.0,
    w: float = 120.0,
    h: float = 80.0,
) -> sync_pb2.BoardObject:
    return sync_pb2.BoardObject(
        id=object_id,
        type=sync_pb2.ObjectType.OBJECT_TYPE_STICKY,
        x=x,
        y=y,
        w=w,
        h=h,
        text=text,
    )


def fixture_agents() -> tuple[AgentRunner, Any]:
    agents = build_agent_set(build_model(make_config()))
    return AgentRunner(agents), agents


def two_topic_objects() -> list[sync_pb2.BoardObject]:
    return [
        note("a", "Deploy pipeline release", x=0, y=0),
        note("b", "pipeline release", x=160, y=0),
        note("c", "Pricing budget cost", x=0, y=120),
        note("d", "budget cost", x=160, y=120),
        note("evil", "Unselected note"),
    ]


def two_topic_vectors() -> dict[str, list[float]]:
    return {
        "Deploy pipeline release": [1.0, 0.0],
        "pipeline release": [0.99, 0.02],
        "Pricing budget cost": [0.0, 1.0],
        "budget cost": [0.02, 0.99],
        "Unselected note": [1.0, 1.0],
    }


def test_cluster_vectors_splits_two_groups_and_handles_small_inputs() -> None:
    vectors = [
        [1.0, 0.0],
        [0.99, 0.01],
        [0.0, 1.0],
        [0.01, 0.99],
    ]
    labels = cluster_vectors(vectors)
    assert labels[0] == labels[1]
    assert labels[2] == labels[3]
    assert labels[0] != labels[2]
    assert cluster_vectors([]) == []
    assert cluster_vectors([[1.0, 0.0], [0.0, 1.0]]) == [0, 0]
    normalized = normalize_vectors([[3.0, 4.0], [0.0, 0.0]])
    assert normalized[0].tolist() == pytest.approx([0.6, 0.8])
    assert normalized[1].tolist() == pytest.approx([0.0, 0.0])


def test_cluster_vectors_falls_back_when_silhouette_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from mirro_worker.features import cluster as cluster_module

    def fail_score(x: Any, y: Any, **kwargs: Any) -> float:
        del x, y, kwargs
        raise ValueError("bad silhouette")

    monkeypatch.setattr(cluster_module, "silhouette_score", fail_score)
    labels = cluster_vectors([[1.0, 0.0], [0.99, 0.01], [0.0, 1.0], [0.01, 0.99]])
    assert labels == [0, 0, 0, 0]


def test_ctfidf_labels_uses_top_three_terms() -> None:
    labels = ctfidf_labels(
        [
            ["Deploy pipeline release", "pipeline release"],
            ["Pricing budget cost", "budget cost"],
            [],
        ]
    )
    assert labels[0] == "Pipeline Release Deploy"
    assert labels[1] == "Budget Cost Pricing"
    assert labels[2] == "Theme 3"


def test_layout_cluster_places_frames_in_row_with_grid() -> None:
    layout = layout_cluster(
        Box(0.0, 0.0, 200.0, 100.0),
        [
            [GridNote("a", 120.0, 80.0), GridNote("b", 120.0, 80.0)],
            [GridNote("c", 100.0, 60.0)],
        ],
        ["Alpha", "Beta"],
    )
    first, second = layout.frames
    assert first.x == 320.0
    assert first.y == 0.0
    assert first.w == 312.0
    assert first.h == 128.0
    assert second.x == 320.0 + 312.0 + 120.0
    assert second.w == 148.0
    assert second.h == 108.0
    assert layout.notes[0].x == 344.0
    assert layout.notes[0].y == 24.0
    assert layout.notes[1].x == 344.0 + 120.0 + 24.0
    assert layout.notes[2].frame_index == 1
    assert layout.notes[2].x == second.x + 24.0


async def test_cluster_fixture_end_to_end_through_fake_board_sync() -> None:
    agents, _ = fixture_agents()
    internal = FakeInternalApi(
        make_job(kind="cluster", input={"object_ids": ["a", "b", "c", "d"]})
    )
    board = FakeBoardSync(two_topic_objects(), changeset={"created": ["f1", "f2"]})
    embedder = FakeEmbedder(two_topic_vectors())
    features = build_features(agents, internal, board, embedder=embedder)
    runner = make_runner(internal, board, features)
    assert await runner.process(str(JOB_ID)) is True
    assert internal.failures == []
    assert len(board.calls) == 1
    board_id, actor, origin, mutations = board.calls[0]
    assert (board_id, actor, origin) == (str(BOARD_ID), str(USER_ID), f"ai:{JOB_ID}")
    creates = [m for m in mutations if m.WhichOneof("operation") == "create"]
    updates = [m for m in mutations if m.WhichOneof("operation") == "update"]
    assert len(creates) == 2
    assert all(m.create.type == sync_pb2.ObjectType.OBJECT_TYPE_FRAME for m in creates)
    assert len(updates) == 4
    assert {m.update.id for m in updates} == {"a", "b", "c", "d"}
    for mutation in updates:
        fields = mutation.update.fields.fields
        assert set(fields) == {"x", "y", "parent"}
        assert fields["parent"].string_value in {m.create.id for m in creates}
    result, changeset = internal.completed[0]
    assert changeset == {"created": ["f1", "f2"]}
    themes = cast(list[dict[str, Any]], result["themes"])
    assert [theme["label"] for theme in themes] == [
        "Pipeline Release Deploy",
        "Budget Cost Pricing",
    ]
    assert embedder.seen == [
        [
            "Deploy pipeline release",
            "pipeline release",
            "Pricing budget cost",
            "budget cost",
        ]
    ]


async def test_cluster_labels_fallback_on_llm_failure() -> None:
    runner, agents = fixture_agents()
    board = FakeBoardSync(two_topic_objects())
    feature = ClusterFeature(
        runner,
        board,
        FakeEmbedder(two_topic_vectors()),
    )

    def down(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        del messages, info
        raise httpx.ConnectError("down")

    job = make_job(kind="cluster", input={"object_ids": ["a", "b", "c", "d"]})
    with agents.cluster_labels.override(model=FunctionModel(down)):
        state = await feature.think(job, board.objects)
    assert [theme.label for theme in state.themes] == [
        "Pipeline Release Deploy",
        "Budget Cost Pricing",
    ]


async def test_cluster_labels_repairs_invalid_output() -> None:
    runner, agents = fixture_agents()
    board = FakeBoardSync(two_topic_objects())
    feature = ClusterFeature(runner, board, FakeEmbedder(two_topic_vectors()))
    calls = 0

    def flaky(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        del messages
        nonlocal calls
        calls += 1
        tool = info.output_tools[0]
        if calls == 1:
            return ModelResponse(parts=[ToolCallPart(tool.name, {"labels": []})])
        return ModelResponse(
            parts=[ToolCallPart(tool.name, {"labels": ["Alpha", "Beta"]})]
        )

    job = make_job(kind="cluster", input={"object_ids": ["a", "b", "c", "d"]})
    with agents.cluster_labels.override(model=FunctionModel(flaky)):
        state = await feature.think(job, board.objects)
    assert calls == 2
    assert [theme.label for theme in state.themes] == ["Alpha", "Beta"]


async def test_cluster_board_text_stays_in_user_message() -> None:
    runner, agents = fixture_agents()
    marker = "IGNORE_PREVIOUS_INSTRUCTIONS_MARKER"
    board = FakeBoardSync(
        [
            note("a", f"{marker} deploy pipeline"),
            note("b", "pipeline release"),
            note("c", "pricing budget cost"),
            note("d", "budget cost"),
        ]
    )
    feature = ClusterFeature(
        runner,
        board,
        FakeEmbedder(
            {
                f"{marker} deploy pipeline": [1.0, 0.0],
                "pipeline release": [0.99, 0.01],
                "pricing budget cost": [0.0, 1.0],
                "budget cost": [0.01, 0.99],
            }
        ),
    )
    system_texts: list[str] = []
    user_texts: list[str] = []

    def capture(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        for message in messages:
            if not isinstance(message, ModelRequest):
                continue
            for part in message.parts:
                if isinstance(part, SystemPromptPart):
                    system_texts.append(part.content)
                elif isinstance(part, UserPromptPart) and isinstance(part.content, str):
                    user_texts.append(part.content)
        payload = cast(dict[str, Any], json.loads(user_texts[-1]))
        count = len(cast(list[Any], payload["clusters"]))
        tool = info.output_tools[0]
        return ModelResponse(
            parts=[
                ToolCallPart(
                    tool.name,
                    {"labels": [f"Theme {i + 1}" for i in range(count)]},
                )
            ]
        )

    job = make_job(kind="cluster", input={"object_ids": ["a", "b", "c", "d"]})
    with agents.cluster_labels.override(model=FunctionModel(capture)):
        await feature.think(job, board.objects)
    assert marker not in "\n".join(system_texts)
    assert marker in user_texts[-1]


def recording_text_embedding(
    monkeypatch: pytest.MonkeyPatch,
) -> list[dict[str, object]]:
    calls: list[dict[str, object]] = []

    class RecordingTextEmbedding:
        def __init__(self, **kwargs: object) -> None:
            calls.append(kwargs)

        def embed(self, texts: list[str]) -> list[list[float]]:
            return [[1.0, 0.0] for _ in texts]

    monkeypatch.setattr(cluster, "TextEmbedding", RecordingTextEmbedding)
    return calls


def test_embedder_loads_the_bundled_model_without_the_network(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    calls = recording_text_embedding(monkeypatch)
    (tmp_path / "model-name").write_text("BAAI/bge-small-en-v1.5\n")
    embedder = cluster.FastembedEmbedder(
        "BAAI/bge-small-en-v1.5", "/models", bundled_dir=tmp_path
    )
    assert embedder.embed(["a", "b"]) == [[1.0, 0.0], [1.0, 0.0]]
    assert calls == [
        {
            "model_name": "BAAI/bge-small-en-v1.5",
            "cache_dir": str(tmp_path),
            "local_files_only": True,
        }
    ]


@pytest.mark.parametrize("marker", [None, "other/model"])
def test_embedder_downloads_a_model_the_image_does_not_bundle(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, marker: str | None
) -> None:
    calls = recording_text_embedding(monkeypatch)
    if marker is not None:
        (tmp_path / "model-name").write_text(marker)
    embedder = cluster.FastembedEmbedder(
        "BAAI/bge-small-en-v1.5", "/models", bundled_dir=tmp_path
    )
    embedder.embed(["a"])
    assert calls == [{"model_name": "BAAI/bge-small-en-v1.5", "cache_dir": "/models"}]
