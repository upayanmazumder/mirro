from __future__ import annotations

import pytest

from conftest import BOARD_ID, JOB_ID, USER_ID, make_config, make_job
from feature_fakes import FakeBoardSync, FakeInternalApi, make_runner
from mirro_worker.errors import WorkerError
from mirro_worker.features import build_features
from mirro_worker.features.summary import (
    MAX_TEXT_CHARS,
    board_bounds,
    collect_texts,
)
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.layout.grid import Box, layout_summary
from mirro_worker.llm.agents import AgentRunner, build_agent_set
from mirro_worker.llm.providers import build_model


def text_object(
    object_id: str,
    text: str,
    *,
    x: float = 0.0,
    y: float = 0.0,
    w: float = 120.0,
    h: float = 80.0,
    kind: sync_pb2.ObjectType = sync_pb2.ObjectType.OBJECT_TYPE_STICKY,
) -> sync_pb2.BoardObject:
    return sync_pb2.BoardObject(
        id=object_id,
        type=kind,
        x=x,
        y=y,
        w=w,
        h=h,
        text=text,
    )


def test_collect_texts_uses_reading_order_and_caps_length() -> None:
    objects = [
        text_object("c", "bottom", x=0.0, y=100.0),
        text_object("b", "top right", x=200.0, y=0.0),
        text_object("a", "top left", x=0.0, y=0.0),
        text_object("empty", "  ", x=10.0, y=10.0),
        text_object(
            "link",
            "connector text",
            kind=sync_pb2.ObjectType.OBJECT_TYPE_CONNECTOR,
        ),
        text_object("other", "not selected", x=0.0, y=200.0),
    ]
    assert collect_texts(objects, None) == [
        "top left",
        "top right",
        "bottom",
        "not selected",
    ]
    assert collect_texts(objects, {"a", "c"}) == ["top left", "bottom"]
    long_objects = [
        text_object("a", "x" * 20_000),
        text_object("b", "y" * 20_000),
    ]
    collected = collect_texts(long_objects, None)
    assert sum(len(item) for item in collected) == MAX_TEXT_CHARS
    assert collected[0] == "x" * 20_000
    assert collected[1] == "y" * 10_000
    assert board_bounds([]) == Box(0.0, 0.0, 0.0, 0.0)
    assert board_bounds(objects) == Box(0.0, 0.0, 320.0, 280.0)


def test_layout_summary_places_frame_to_right_with_action_stickies() -> None:
    layout = layout_summary(
        Box(0.0, 0.0, 100.0, 50.0),
        "short summary",
        ["First action", "Second action", "Third action"],
    )
    assert layout.frame.x == 220.0
    assert layout.frame.y == 0.0
    assert layout.frame.w == 480.0
    assert layout.text.x == 244.0
    assert layout.text.y == 24.0
    assert layout.text.w == 432.0
    assert len(layout.actions) == 3
    assert layout.actions[0].x == 244.0
    assert layout.actions[1].x == 244.0 + 204.0 + 24.0
    assert layout.actions[2].y == layout.actions[0].y + 120.0 + 24.0
    assert layout.frame.h > layout.actions[2].y + 120.0
    no_actions = layout_summary(None, "short summary", [])
    assert no_actions.frame.x == 120.0
    assert no_actions.actions == ()


async def test_summary_fixture_end_to_end_through_fake_board_sync() -> None:
    agents = AgentRunner(build_agent_set(build_model(make_config())))
    objects = [
        text_object(
            "a",
            "Launch the board. We should test offline mode. Costs are low.",
            x=0.0,
            y=0.0,
        ),
        text_object("b", "Another note.", x=200.0, y=0.0),
    ]
    internal = FakeInternalApi(
        make_job(kind="summary", input={"kind": "summary", "scope": "board"})
    )
    board = FakeBoardSync(objects, changeset={"created": ["summary-objects"]})
    features = build_features(agents, internal, board)
    runner = make_runner(internal, board, features)
    assert await runner.process(str(JOB_ID)) is True
    assert internal.failures == []
    assert len(board.calls) == 1
    board_id, actor, origin, mutations = board.calls[0]
    assert (board_id, actor, origin) == (str(BOARD_ID), str(USER_ID), f"ai:{JOB_ID}")
    assert all(m.WhichOneof("operation") == "create" for m in mutations)
    frame = mutations[0].create
    assert frame.type == sync_pb2.ObjectType.OBJECT_TYPE_FRAME
    assert frame.text == "Board summary · 2026-12-21"
    text_mutation = mutations[1].create
    assert text_mutation.type == sync_pb2.ObjectType.OBJECT_TYPE_TEXT
    assert text_mutation.text.startswith("Launch the board.")
    assert text_mutation.parent == frame.id
    stickies = [
        m.create
        for m in mutations
        if m.create.type == sync_pb2.ObjectType.OBJECT_TYPE_STICKY
    ]
    assert [sticky.text for sticky in stickies] == ["We should test offline mode."]
    assert all(sticky.parent == frame.id for sticky in stickies)
    assert len(mutations) == 3
    result, changeset = internal.completed[0]
    assert changeset == {"created": ["summary-objects"]}
    assert result["summary"].startswith("Launch the board.")
    assert result["key_points"] == [
        "Launch the board.",
        "We should test offline mode.",
        "Costs are low.",
        "Another note.",
    ]
    assert result["action_items"] == ["We should test offline mode."]


async def test_summary_selection_scope_filters_and_rejects_bad_scope() -> None:
    agents = AgentRunner(build_agent_set(build_model(make_config())))
    objects = [
        text_object("a", "Selected note. We should ship."),
        text_object("b", "Hidden note."),
    ]
    board = FakeBoardSync(objects)
    feature = build_features(agents, FakeInternalApi(), board)["summary"]
    job = make_job(
        kind="summary",
        input={"kind": "summary", "scope": "selection", "object_ids": ["a"]},
    )
    state = await feature.think(job, objects)
    assert state.summary.startswith("Selected note.")
    assert "Hidden note." not in state.key_points
    bad_job = make_job(kind="summary", input={"kind": "summary", "scope": "other"})
    with pytest.raises(WorkerError) as error:
        await feature.think(bad_job, objects)
    assert error.value.code == "ai_output_invalid"


async def test_summary_cancel_before_apply_skips_board_sync() -> None:
    agents = AgentRunner(build_agent_set(build_model(make_config())))
    objects = [text_object("a", "Launch the board.")]
    internal = FakeInternalApi(
        make_job(kind="summary", input={"kind": "summary", "scope": "board"}),
        cancel_at=90,
    )
    board = FakeBoardSync(objects)
    features = build_features(agents, internal, board)
    runner = make_runner(internal, board, features)
    assert await runner.process(str(JOB_ID)) is True
    assert board.calls == []
    assert internal.completed == []
    assert (90, "Applying") in internal.stages
