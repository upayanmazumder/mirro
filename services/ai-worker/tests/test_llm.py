from __future__ import annotations

import json
from dataclasses import fields
from typing import Any

import httpx
import pytest
from pydantic_ai import Agent, NativeOutput
from pydantic_ai.exceptions import UnexpectedModelBehavior, UserError
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.openai import OpenAIChatModel

from conftest import make_config
from mirro_worker.errors import WorkerError
from mirro_worker.llm.agents import (
    AGENT_TIMEOUT_SECONDS,
    AgentRunner,
    AgentSet,
    BoardSummary,
    ClusterLabels,
    DesignCritique,
    DiagramGraph,
    VoiceNotes,
    build_agent_set,
)
from mirro_worker.llm.providers import build_model


def agent_list(agents: AgentSet) -> list[Agent[None, Any]]:
    return [getattr(agents, field.name) for field in fields(agents)]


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


def test_diagram_schema_avoids_gemini_array_state_expansion() -> None:
    schema = DiagramGraph.model_json_schema()
    for field in ("nodes", "edges"):
        array_schema = schema["properties"][field]
        assert array_schema["type"] == "array"
        assert "$ref" in array_schema["items"]
        assert "maxItems" not in array_schema


@pytest.mark.parametrize(
    "changes",
    [
        {"nodes": []},
        {"nodes": [{"id": "", "label": "A", "kind": "service"}]},
        {"nodes": [{"id": "a" * 41, "label": "A", "kind": "service"}]},
        {"nodes": [{"id": "a", "label": "A" * 81, "kind": "service"}]},
        {"nodes": [{"id": "a", "label": "A", "kind": "shell"}]},
        {"nodes": [{"id": "a", "label": "A", "kind": "service", "group": "g" * 61}]},
        {"nodes": [{"id": "a", "label": "A", "kind": "service", "command": "run"}]},
        {"edges": [{"source": "a", "target": "a", "label": "e" * 81}]},
    ],
)
def test_diagram_runtime_rejects_unsafe_output(changes: dict[str, object]) -> None:
    data: dict[str, object] = {
        "nodes": [{"id": "a", "label": "A", "kind": "service"}],
        "edges": [],
    }
    data.update(changes)
    with pytest.raises(ValueError):
        DiagramGraph.model_validate(data)


async def test_diagram_agent_rejects_oversized_graph() -> None:
    agents = build_agent_set(build_model(make_config()))

    def oversized(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        graph = {
            "nodes": [
                {"id": str(index), "label": "Node", "kind": "service"}
                for index in range(41)
            ],
            "edges": [],
        }
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, graph)])

    with agents.diagram_graph.override(model=FunctionModel(oversized)):
        with pytest.raises(WorkerError) as error:
            await AgentRunner(agents).diagram_graph("draw the architecture")
    assert error.value.code == "ai_output_invalid"


@pytest.mark.parametrize(("field", "limit"), [("nodes", 40), ("edges", 80)])
def test_diagram_runtime_keeps_graph_limits(field: str, limit: int) -> None:
    data = {
        "nodes": [{"id": "a", "label": "A", "kind": "service"}],
        "edges": [],
    }
    if field == "nodes":
        data[field] = [
            {"id": str(index), "label": "Node", "kind": "service"}
            for index in range(limit + 1)
        ]
    else:
        data[field] = [{"source": "a", "target": "a"}] * (limit + 1)
    with pytest.raises(ValueError, match="at most"):
        DiagramGraph.model_validate(data)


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


def test_native_output_wraps_every_agent_output_type() -> None:
    agents = build_agent_set(build_model(make_config()), native_output=True)

    for agent in agent_list(agents):
        assert isinstance(agent.output_type, NativeOutput)


def test_default_agents_keep_tool_output() -> None:
    agents = build_agent_set(build_model(make_config()))

    for agent in agent_list(agents):
        assert not isinstance(agent.output_type, NativeOutput)


async def test_native_output_agent_validates_json_text_reply() -> None:
    agents = build_agent_set(build_model(make_config()), native_output=True)

    def reply(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        assert info.model_request_parameters.output_mode == "native"
        assert not info.output_tools
        return ModelResponse(parts=[TextPart(json.dumps({"labels": ["Speed"]}))])

    with agents.cluster_labels.override(model=FunctionModel(reply)):
        result = await AgentRunner(agents).cluster_labels("notes")

    assert result.labels == ["Speed"]
