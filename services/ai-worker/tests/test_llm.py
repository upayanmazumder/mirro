from __future__ import annotations

import json

import httpx
import pytest
from pydantic_ai.exceptions import UnexpectedModelBehavior, UserError
from pydantic_ai.messages import ModelMessage, ModelResponse, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.openai import OpenAIChatModel

from conftest import make_config
from mirro_worker.errors import WorkerError
from mirro_worker.llm.agents import (
    AGENT_TIMEOUT_SECONDS,
    AgentRunner,
    BoardSummary,
    ClusterLabels,
    DesignCritique,
    DiagramGraph,
    VoiceNotes,
    build_agent_set,
)
from mirro_worker.llm.providers import build_model


def fixture_runner() -> AgentRunner:
    return AgentRunner(build_agent_set(build_model(make_config())))


async def test_fixture_agents_produce_structured_output() -> None:
    runner = fixture_runner()
    labels = await runner.cluster_labels(
        json.dumps(
            {
                "clusters": [
                    {"texts": ["deploy pipeline release", "pipeline release"]},
                    {"texts": ["pricing budget cost", "budget cost"]},
                ]
            }
        )
    )
    assert isinstance(labels, ClusterLabels)
    assert len(labels.labels) == 2
    assert labels.labels[0] == "Pipeline Release Deploy"
    fallback_labels = await runner.cluster_labels("plain words only")
    assert fallback_labels.labels == ["Only Plain Words"]
    empty_labels = await runner.cluster_labels(json.dumps({"clusters": [{}]}))
    assert empty_labels.labels == ["Theme 1"]

    graph = await runner.diagram_graph("draw the architecture")
    assert isinstance(graph, DiagramGraph)
    assert len(graph.nodes) == 5
    assert len(graph.edges) == 4

    summary = await runner.board_summary(
        json.dumps(
            {"texts": ["Launch the board. We should test offline mode. Costs are low."]}
        )
    )
    assert isinstance(summary, BoardSummary)
    assert summary.summary.startswith("Launch the board.")
    assert summary.key_points == [
        "Launch the board.",
        "We should test offline mode.",
        "Costs are low.",
    ]
    assert summary.action_items == ["We should test offline mode."]
    empty_summary = await runner.board_summary(json.dumps({}))
    assert empty_summary.summary == "The board has no notes yet."

    critique = await runner.design_critique(
        json.dumps(
            {
                "objects": [
                    {"id": "o1", "text": "First note", "x": 10, "y": 20},
                    {"id": "o2", "text": " "},
                    "invalid",
                ]
            }
        )
    )
    assert isinstance(critique, DesignCritique)
    assert len(critique.findings) == 1
    assert critique.findings[0].object_id == "o1"
    assert critique.findings[0].anchor_x == 10.0
    empty_critique = await runner.design_critique(json.dumps({}))
    assert empty_critique.findings[0].object_id is None
    fallback_number = await runner.design_critique(
        json.dumps({"objects": [{"id": "o1", "text": "x", "x": "bad", "y": 1e9}]})
    )
    assert fallback_number.findings[0].anchor_x == 0.0
    assert fallback_number.findings[0].anchor_y == 10_000_000.0

    notes = await runner.voice_notes(
        json.dumps({"transcript": "First point. Second point! Third?"})
    )
    assert isinstance(notes, VoiceNotes)
    assert notes.notes == ["First point.", "Second point!", "Third?"]
    empty_notes = await runner.voice_notes(json.dumps({"transcript": ""}))
    assert empty_notes.notes == ["No speech was detected."]


def test_output_schema_validation() -> None:
    with pytest.raises(ValueError, match="1 to 40"):
        ClusterLabels(labels=["x" * 41])
    with pytest.raises(ValueError, match="1 to 40"):
        ClusterLabels(labels=[" "])
    with pytest.raises(ValueError, match="unique"):
        DiagramGraph.model_validate(
            {
                "nodes": [{"id": "a", "label": "A", "kind": "service"}] * 2,
                "edges": [],
            }
        )
    with pytest.raises(ValueError, match="existing nodes"):
        DiagramGraph.model_validate(
            {
                "nodes": [{"id": "a", "label": "A", "kind": "service"}],
                "edges": [{"source": "a", "target": "b"}],
            }
        )
    with pytest.raises(ValueError, match="120 words"):
        BoardSummary(summary=" ".join(["word"] * 121), key_points=[], action_items=[])
    with pytest.raises(ValueError, match="required"):
        BoardSummary(summary=" ", key_points=[], action_items=[])
    with pytest.raises(ValueError, match="empty"):
        BoardSummary(summary="ok", key_points=[" "], action_items=[])
    with pytest.raises(ValueError, match="1 to 140"):
        VoiceNotes(notes=["x" * 141])
    with pytest.raises(ValueError, match="1 to 140"):
        VoiceNotes(notes=[" "])
    with pytest.raises(ValueError, match="validation"):
        from mirro_worker.llm.agents import CritiqueFinding

        CritiqueFinding(body="", anchor_x=0.0, anchor_y=0.0)


async def test_agent_override_maps_output_errors() -> None:
    agents = build_agent_set(build_model(make_config()))

    def invalid(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        tool = info.output_tools[0]
        return ModelResponse(parts=[ToolCallPart(tool.name, {"labels": []})])

    bad_model = FunctionModel(invalid)
    runner = AgentRunner(agents)
    with agents.cluster_labels.override(model=bad_model):
        with pytest.raises(WorkerError) as error:
            await runner.cluster_labels("hello")
    assert error.value.code == "ai_output_invalid"
    assert isinstance(error.value.cause, UnexpectedModelBehavior)


async def test_agent_maps_timeout_and_provider_errors() -> None:
    agents = build_agent_set(build_model(make_config()))

    def slow(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        raise TimeoutError("slow")

    def provider_error(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        raise httpx.ConnectError("down")

    def user_error(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        raise UserError("bad configuration")

    runner = AgentRunner(agents)
    with agents.cluster_labels.override(model=FunctionModel(slow)):
        with pytest.raises(WorkerError) as timeout:
            await runner.cluster_labels("hello")
    assert timeout.value.code == "ai_job_timeout"
    with agents.diagram_graph.override(model=FunctionModel(provider_error)):
        with pytest.raises(WorkerError) as provider:
            await runner.diagram_graph("hello")
    assert provider.value.code == "ai_provider_unavailable"
    with agents.board_summary.override(model=FunctionModel(user_error)):
        with pytest.raises(WorkerError) as user:
            await runner.board_summary("hello")
    assert user.value.code == "internal_error"
    assert AGENT_TIMEOUT_SECONDS == 60.0


def test_build_models() -> None:
    fixture_model = build_model(make_config())
    assert isinstance(fixture_model, FunctionModel)
    google = build_model(
        make_config(
            llm_provider="google",
            llm_model="gemini-2.5-flash",
            llm_api_key="key",
        )
    )
    assert isinstance(google, GoogleModel)
    openai = build_model(
        make_config(
            llm_provider="openai-compatible",
            llm_model="qwen2.5:3b",
            llm_base_url="http://ollama:11434/v1",
        )
    )
    assert isinstance(openai, OpenAIChatModel)
    with pytest.raises(ValueError, match="unsupported provider"):
        build_model(make_config(llm_provider="bogus"))
