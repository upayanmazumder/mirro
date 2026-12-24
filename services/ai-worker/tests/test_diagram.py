from __future__ import annotations

import asyncio
import itertools
import json
import math
import shutil
from pathlib import Path
from typing import Any

import pytest

from conftest import BOARD_ID, JOB_ID, USER_ID, make_config, make_job
from feature_fakes import (
    FakeBoardSync,
    FakeDotRunner,
    FakeInternalApi,
    as_board,
    make_runner,
)
from mirro_worker.errors import WorkerError
from mirro_worker.features import build_features
from mirro_worker.features.diagram import DiagramFeature, DiagramState
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.layout.graphviz import (
    FRAME_TOP_PADDING,
    NODE_FILLS,
    NODE_SEPARATION_INCHES,
    WIDE_NODE_SEPARATION_INCHES,
    DotRunner,
    SubprocessDotRunner,
    build_dot,
    layout_diagram,
)
from mirro_worker.layout.grid import Box, boxes_overlap
from mirro_worker.layout.score import layout_score
from mirro_worker.layout.text_metrics import (
    ELLIPSE_INSET,
    LINE_HEIGHT,
    MIN_HEIGHT,
    MIN_WIDTH,
    RECT_PADDING,
    node_size,
    text_width,
    wrap_text,
)
from mirro_worker.llm.agents import (
    AgentRunner,
    DiagramEdge,
    DiagramGraph,
    DiagramNode,
    build_agent_set,
)
from mirro_worker.llm.providers import build_model


def ids() -> Any:
    counter = itertools.count(1)
    return lambda: f"obj-{next(counter)}"


def simple_graph() -> DiagramGraph:
    return DiagramGraph(
        nodes=[
            DiagramNode(id="a", label="API", kind="service"),
            DiagramNode(id="b", label="DB", kind="datastore"),
        ],
        edges=[DiagramEdge(source="a", target="b", label="Reads")],
    )


def canned_dot(positions: dict[str, tuple[float, float]]) -> dict[str, Any]:
    return {
        "objects": [
            {
                "name": name,
                "pos": f"{x},{y}",
                "width": 1.0,
                "height": 0.5,
            }
            for name, (x, y) in positions.items()
        ]
    }


def fixture_positions() -> dict[str, tuple[float, float]]:
    return {
        "n0": (72.0, 36.0),
        "n1": (216.0, 72.0),
        "n2": (360.0, 72.0),
        "n3": (504.0, 36.0),
        "n4": (504.0, 108.0),
    }


def test_build_dot_sets_rankdir_clusters_and_shapes() -> None:
    graph = DiagramGraph(
        nodes=[
            DiagramNode(id="client", label='Client "web"', kind="client"),
            DiagramNode(id="api", label="API", kind="service", group="Backend"),
            DiagramNode(id="db", label="DB", kind="datastore", group="Backend"),
            DiagramNode(id="queue", label="Queue", kind="queue"),
        ],
        edges=[
            DiagramEdge(source="client", target="api", label="HTTPS"),
            DiagramEdge(source="api", target="db"),
        ],
    )
    source = build_dot(graph)
    assert "rankdir=LR" in source
    assert "rankdir=TB" in build_dot(graph, "TB")
    assert f"nodesep={NODE_SEPARATION_INCHES}," in source
    assert "nodesep=1.5," in build_dot(graph, "LR", 1.5)
    assert "fontsize=14" in source
    assert "subgraph cluster_0" in source
    assert 'label="Backend"' in source
    assert "fixedsize=true" in source
    assert "shape=box" in source
    assert "shape=ellipse" in source
    assert "n0 -> n1" in source
    assert '[label="HTTPS"]' in source
    assert "n1 -> n2;" in source


def test_layout_diagram_uses_label_sizes_and_centres_on_the_origin() -> None:
    graph = simple_graph()
    layout = layout_diagram(
        graph,
        canned_dot({"n0": (72.0, 36.0), "n1": (216.0, 36.0)}),
        origin_x=10.0,
        origin_y=20.0,
        id_factory=ids(),
    )
    assert len(layout.frames) == 0
    first, second = layout.nodes
    left = min(node.x for node in layout.nodes)
    right = max(node.x + node.w for node in layout.nodes)
    top = min(node.y for node in layout.nodes)
    bottom = max(node.y + node.h for node in layout.nodes)
    assert (left + right) / 2 == pytest.approx(10.0)
    assert (top + bottom) / 2 == pytest.approx(20.0)
    assert (first.w, first.h) == (MIN_WIDTH + 0.0, MIN_HEIGHT)
    assert first.kind == "rect"
    assert first.fill == NODE_FILLS["service"]
    assert second.kind == "ellipse"
    assert second.fill == NODE_FILLS["datastore"]
    assert second.y + second.h / 2 == pytest.approx(first.y + first.h / 2)
    edge = layout.edges[0]
    assert edge.source_id == first.id
    assert edge.target_id == second.id
    assert (edge.source_anchor, edge.target_anchor) == ("right", "left")
    assert edge.source_x == pytest.approx(first.x + first.w)
    assert edge.target_x == pytest.approx(second.x)


def test_long_label_gets_a_box_that_holds_the_wrapped_text() -> None:
    label = "Warehouse Management Notification Service"
    rect = node_size(label, ellipse=False)
    lines = wrap_text(label, rect.w - RECT_PADDING)
    assert len(lines) > 1
    assert max(text_width(line) for line in lines) <= rect.w - RECT_PADDING
    assert len(lines) * LINE_HEIGHT <= rect.h - RECT_PADDING
    ellipse = node_size(label, ellipse=True)
    inner_w = ellipse.w * math.sqrt(0.5) - ELLIPSE_INSET
    inner_h = ellipse.h * math.sqrt(0.5) - ELLIPSE_INSET
    ellipse_lines = wrap_text(label, inner_w)
    assert max(text_width(line) for line in ellipse_lines) <= inner_w
    assert len(ellipse_lines) * LINE_HEIGHT <= inner_h
    assert rect.w % 8 == 0 and rect.h % 8 == 0
    assert ellipse.w % 8 == 0 and ellipse.h % 8 == 0


def test_word_wider_than_a_line_breaks_between_characters() -> None:
    label = "W" * 40
    size = node_size(label, ellipse=False)
    lines = wrap_text(label, size.w - RECT_PADDING)
    assert len(lines) > 1
    assert "".join(lines) == label
    assert len(lines) * LINE_HEIGHT <= size.h - RECT_PADDING


def test_short_label_never_shrinks_below_the_minimum() -> None:
    for ellipse in (False, True):
        size = node_size("A", ellipse=ellipse)
        assert size.w >= MIN_WIDTH
        assert size.h >= MIN_HEIGHT


def test_layout_diagram_moves_to_the_nearest_free_space_when_view_is_taken() -> None:
    graph = simple_graph()
    dot = canned_dot({"n0": (72.0, 36.0), "n1": (216.0, 36.0)})
    occupied = [Box(0.0, 100.0, 300.0, 200.0), Box(400.0, 50.0, 100.0, 100.0)]
    layout = layout_diagram(
        graph,
        dot,
        origin_x=50.0,
        origin_y=150.0,
        id_factory=ids(),
        occupied=occupied,
    )
    moved = Box(
        min(node.x for node in layout.nodes),
        min(node.y for node in layout.nodes),
        max(node.x + node.w for node in layout.nodes)
        - min(node.x for node in layout.nodes),
        max(node.y + node.h for node in layout.nodes)
        - min(node.y for node in layout.nodes),
    )
    assert not any(boxes_overlap(moved, box) for box in occupied)
    # The old rule jumped right of all content, past x = 620.
    assert moved.x < 500.0
    assert abs(moved.x + moved.w / 2 - 50.0) < 400.0
    clear = layout_diagram(
        graph,
        dot,
        origin_x=1000.0,
        origin_y=1000.0,
        id_factory=ids(),
        occupied=occupied,
    )
    clear_left = min(node.x for node in clear.nodes)
    clear_right = max(node.x + node.w for node in clear.nodes)
    assert (clear_left + clear_right) / 2 == pytest.approx(1000.0)


def test_connectors_attach_to_the_sides_that_face_each_other() -> None:
    graph = simple_graph()
    below = layout_diagram(
        graph,
        canned_dot({"n0": (72.0, 108.0), "n1": (72.0, 36.0)}),
        origin_x=0.0,
        origin_y=0.0,
        id_factory=ids(),
    )
    first, second = below.nodes
    edge = below.edges[0]
    assert (edge.source_anchor, edge.target_anchor) == ("bottom", "top")
    assert edge.source_y == pytest.approx(first.y + first.h)
    assert edge.target_y == pytest.approx(second.y)
    above = layout_diagram(
        graph,
        canned_dot({"n0": (72.0, 36.0), "n1": (72.0, 108.0)}),
        origin_x=0.0,
        origin_y=0.0,
        id_factory=ids(),
    )
    assert (above.edges[0].source_anchor, above.edges[0].target_anchor) == (
        "top",
        "bottom",
    )
    left = layout_diagram(
        graph,
        canned_dot({"n0": (360.0, 36.0), "n1": (72.0, 36.0)}),
        origin_x=0.0,
        origin_y=0.0,
        id_factory=ids(),
    )
    assert (left.edges[0].source_anchor, left.edges[0].target_anchor) == (
        "left",
        "right",
    )


def test_cluster_box_widens_the_frame_to_cover_its_title() -> None:
    graph = DiagramGraph(
        nodes=[DiagramNode(id="a", label="A", kind="service", group="Backend")],
        edges=[],
    )
    dot = canned_dot({"n0": (100.0, 100.0)})
    plain = layout_diagram(
        graph, dot, origin_x=0.0, origin_y=0.0, id_factory=ids()
    ).frames[0]
    dot["objects"].append({"name": "cluster_0", "bb": "0,0,400,200"})
    boxed = layout_diagram(
        graph, dot, origin_x=0.0, origin_y=0.0, id_factory=ids()
    ).frames[0]
    assert boxed.w == pytest.approx(400.0 * 1.33)
    assert boxed.w > plain.w
    assert boxed.h >= plain.h


def test_graph_with_nodes_and_groups_over_the_limit_fails_validation() -> None:
    nodes = [
        DiagramNode(id=f"n{i}", label=f"N{i}", kind="service", group="G")
        for i in range(40)
    ]
    with pytest.raises(ValueError, match="at most 40"):
        DiagramGraph(nodes=nodes, edges=[])
    fits = [node.model_copy(update={"group": None}) for node in nodes]
    assert len(DiagramGraph(nodes=fits, edges=[]).nodes) == 40


def test_layout_diagram_groups_frames_with_padding() -> None:
    graph = DiagramGraph(
        nodes=[
            DiagramNode(id="a", label="A", kind="service", group="Backend"),
            DiagramNode(id="b", label="B", kind="service", group="Backend"),
        ],
        edges=[],
    )
    layout = layout_diagram(
        graph,
        canned_dot({"n0": (100.0, 100.0), "n1": (250.0, 100.0)}),
        origin_x=0.0,
        origin_y=0.0,
        id_factory=ids(),
    )
    frame = layout.frames[0]
    assert frame.text == "Backend"
    assert frame.x + frame.w / 2 == pytest.approx(0.0)
    assert frame.y + frame.h / 2 == pytest.approx(0.0)
    assert layout.nodes[0].parent == frame.id
    assert layout.nodes[1].parent == frame.id
    assert frame.w == pytest.approx(
        max(node.x + node.w for node in layout.nodes)
        - min(n.x for n in layout.nodes)
        + 48.0
    )
    assert frame.h == pytest.approx(
        max(node.y + node.h for node in layout.nodes)
        - min(n.y for n in layout.nodes)
        + 24.0
        + FRAME_TOP_PADDING
    )


def test_layout_diagram_truncates_edges_to_created_object_limit() -> None:
    graph = DiagramGraph(
        nodes=[
            DiagramNode(id="a", label="A", kind="service"),
            DiagramNode(id="b", label="B", kind="service"),
        ],
        edges=[
            DiagramEdge(source="a", target="b"),
            DiagramEdge(source="a", target="b"),
            DiagramEdge(source="a", target="b"),
        ],
    )
    layout = layout_diagram(
        graph,
        canned_dot({"n0": (100.0, 100.0), "n1": (250.0, 100.0)}),
        origin_x=0.0,
        origin_y=0.0,
        id_factory=ids(),
        max_created=4,
    )
    assert len(layout.edges) == 2
    with pytest.raises(WorkerError) as error:
        layout_diagram(
            graph,
            canned_dot({"n0": (100.0, 100.0), "n1": (250.0, 100.0)}),
            origin_x=0.0,
            origin_y=0.0,
            id_factory=ids(),
            max_created=1,
        )
    assert error.value.code == "ai_output_invalid"


async def test_diagram_fixture_end_to_end_through_fake_board_sync() -> None:
    agents = AgentRunner(build_agent_set(build_model(make_config())))
    job = make_job(
        kind="diagram",
        input={
            "kind": "diagram",
            "prompt": "Draw the URL shortener architecture",
            "x": 100.0,
            "y": 200.0,
        },
    )
    internal = FakeInternalApi(job)
    board = FakeBoardSync(changeset={"created": ["diagram-creations"]})
    dot = FakeDotRunner(canned_dot(fixture_positions()))
    features = build_features(agents, internal, board, dot_runner=dot)
    runner = make_runner(internal, board, features)
    assert await runner.process(str(JOB_ID)) is True
    assert internal.failures == []
    assert len(board.calls) == 1
    board_id, actor, origin, mutations = board.calls[0]
    assert (board_id, actor, origin) == (str(BOARD_ID), str(USER_ID), f"ai:{JOB_ID}")
    assert all(m.WhichOneof("operation") == "create" for m in mutations)
    kinds = [m.create.type for m in mutations]
    assert kinds.count(sync_pb2.ObjectType.OBJECT_TYPE_FRAME) == 1
    assert kinds.count(sync_pb2.ObjectType.OBJECT_TYPE_RECT) == 3
    assert kinds.count(sync_pb2.ObjectType.OBJECT_TYPE_ELLIPSE) == 2
    assert kinds.count(sync_pb2.ObjectType.OBJECT_TYPE_CONNECTOR) == 4
    node_ids = {
        m.create.id
        for m in mutations
        if m.create.type
        in (
            sync_pb2.ObjectType.OBJECT_TYPE_RECT,
            sync_pb2.ObjectType.OBJECT_TYPE_ELLIPSE,
        )
    }
    connectors = [
        m.create
        for m in mutations
        if m.create.type == sync_pb2.ObjectType.OBJECT_TYPE_CONNECTOR
    ]
    for connector in connectors:
        assert connector.HasField("from")
        assert connector.HasField("to")
        assert getattr(connector, "from").object_id in node_ids
        assert connector.to.object_id in node_ids
    result, changeset = internal.completed[0]
    assert changeset == {"created": ["diagram-creations"]}
    assert result == {"nodes": 5, "edges": 4, "groups": ["Backend"]}
    assert sorted("rankdir=LR" in source for source in dot.sources) == [
        False,
        True,
        True,
    ]
    assert any("rankdir=TB" in source for source in dot.sources)
    assert any(
        f"nodesep={WIDE_NODE_SEPARATION_INCHES}" in source for source in dot.sources
    )


async def test_diagram_feature_keeps_the_layout_without_connector_collisions() -> None:
    graph = DiagramGraph(
        nodes=[
            DiagramNode(id="a", label="A", kind="service"),
            DiagramNode(id="b", label="B", kind="service"),
            DiagramNode(id="c", label="C", kind="service"),
        ],
        edges=[
            DiagramEdge(source="a", target="b"),
            DiagramEdge(source="b", target="c"),
            DiagramEdge(source="a", target="c"),
        ],
    )
    # Left to right puts B in the way of the connector from A to C.
    left_to_right = canned_dot(
        {"n0": (72.0, 144.0), "n1": (288.0, 144.0), "n2": (504.0, 144.0)}
    )
    top_down = canned_dot(
        {"n0": (72.0, 144.0), "n1": (288.0, 36.0), "n2": (504.0, 144.0)}
    )
    agents = AgentRunner(build_agent_set(build_model(make_config())))
    board = as_board(FakeBoardSync())
    feature = DiagramFeature(
        agents, board, FakeDotRunner(left_to_right, top_down=top_down)
    )
    state = DiagramState(graph=graph, origin_x=0.0, origin_y=0.0, occupied=())
    chosen = await feature.layout(make_job(kind="diagram"), state)
    first, middle, last = chosen.nodes
    assert middle.y > first.y
    assert first.y == pytest.approx(last.y)
    only_left_to_right = DiagramFeature(agents, board, FakeDotRunner(left_to_right))
    kept = await only_left_to_right.layout(make_job(kind="diagram"), state)
    assert kept.nodes[0].y == pytest.approx(kept.nodes[1].y)


async def test_diagram_feature_prefers_the_wide_separation_when_it_is_cleaner() -> None:
    graph = DiagramGraph(
        nodes=[
            DiagramNode(id="a", label="A", kind="service"),
            DiagramNode(id="b", label="B", kind="service"),
            DiagramNode(id="c", label="C", kind="service"),
        ],
        edges=[
            DiagramEdge(source="a", target="b"),
            DiagramEdge(source="b", target="c"),
            DiagramEdge(source="a", target="c"),
        ],
    )
    # Plain and top down layouts put B in the way of the connector from A to C.
    blocked = canned_dot(
        {"n0": (72.0, 144.0), "n1": (288.0, 144.0), "n2": (504.0, 144.0)}
    )
    clear = canned_dot({"n0": (72.0, 144.0), "n1": (288.0, 36.0), "n2": (504.0, 144.0)})
    agents = AgentRunner(build_agent_set(build_model(make_config())))
    feature = DiagramFeature(
        agents,
        as_board(FakeBoardSync()),
        FakeDotRunner(blocked, top_down=blocked, wide=clear),
    )
    state = DiagramState(graph=graph, origin_x=0.0, origin_y=0.0, occupied=())
    chosen = await feature.layout(make_job(kind="diagram"), state)
    first, middle, last = chosen.nodes
    assert middle.y > first.y
    assert first.y == pytest.approx(last.y)


async def test_diagram_feature_keeps_plain_left_to_right_on_a_tie() -> None:
    graph = simple_graph()
    plain = canned_dot({"n0": (72.0, 36.0), "n1": (288.0, 36.0)})
    # A translation changes no score, so only the order can decide.
    shifted = canned_dot({"n0": (72.0, 336.0), "n1": (288.0, 336.0)})
    agents = AgentRunner(build_agent_set(build_model(make_config())))
    feature = DiagramFeature(
        agents,
        as_board(FakeBoardSync()),
        FakeDotRunner(plain, top_down=shifted, wide=shifted),
    )
    state = DiagramState(graph=graph, origin_x=0.0, origin_y=0.0, occupied=())
    kept = await feature.layout(make_job(kind="diagram"), state)
    expected = layout_diagram(graph, plain, 0.0, 0.0, ids(), occupied=())
    assert [node.y for node in kept.nodes] == [node.y for node in expected.nodes]


@pytest.mark.integration
@pytest.mark.skipif(shutil.which("dot") is None, reason="graphviz is not installed")
async def test_real_dot_layout() -> None:
    graph = DiagramGraph(
        nodes=[
            DiagramNode(id="client", label="Client", kind="client"),
            DiagramNode(id="api", label="API", kind="service", group="Backend"),
            DiagramNode(id="db", label="DB", kind="datastore", group="Backend"),
        ],
        edges=[
            DiagramEdge(source="client", target="api", label="HTTPS"),
            DiagramEdge(source="api", target="db"),
        ],
    )
    runner: DotRunner = SubprocessDotRunner()
    for rankdir in ("LR", "TB"):
        dot_json = await runner.render(build_dot(graph, rankdir))
        # Graphviz reports a box for each cluster, in points with y up.
        cluster = next(o for o in dot_json["objects"] if o["name"] == "cluster_0")
        assert len(cluster["bb"].split(",")) == 4
        layout = layout_diagram(
            graph,
            dot_json,
            origin_x=0.0,
            origin_y=0.0,
            id_factory=ids(),
        )
        assert len(layout.nodes) == 3
        assert len(layout.frames) == 1
        assert len(layout.edges) == 2
        assert layout_score(layout)[:2] == (0, 0)


@pytest.mark.integration
@pytest.mark.skipif(shutil.which("dot") is None, reason="graphviz is not installed")
async def test_real_dot_checkout_flow_stays_under_three_to_one() -> None:
    raw = json.loads(
        (Path(__file__).parent / "fixtures" / "checkout_graph.json").read_text()
    )
    graph = DiagramGraph.model_validate(raw)
    agents = AgentRunner(build_agent_set(build_model(make_config())))
    feature = DiagramFeature(agents, as_board(FakeBoardSync()), SubprocessDotRunner())
    state = DiagramState(graph=graph, origin_x=0.0, origin_y=0.0, occupied=())
    chosen = await feature.layout(make_job(kind="diagram"), state)
    shapes = [*chosen.nodes, *chosen.frames]
    width = max(s.x + s.w for s in shapes) - min(s.x for s in shapes)
    height = max(s.y + s.h for s in shapes) - min(s.y for s in shapes)
    assert width / height < 3.0
    assert layout_score(chosen)[:2] == (0, 1)


class FakeProcess:
    def __init__(
        self,
        *,
        returncode: int = 0,
        stdout: bytes = b"{}",
        error: BaseException | None = None,
    ) -> None:
        self.returncode = returncode
        self._stdout = stdout
        self._error = error
        self.killed = False

    async def communicate(self, data: bytes | None = None) -> tuple[bytes, bytes]:
        del data
        if self._error is not None:
            raise self._error
        return self._stdout, b""

    def kill(self) -> None:
        self.killed = True

    async def wait(self) -> int:
        return self.returncode


async def test_subprocess_dot_runner_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    runner = SubprocessDotRunner()

    async def nonzero(*args: Any, **kwargs: Any) -> FakeProcess:
        del args, kwargs
        return FakeProcess(returncode=1)

    monkeypatch.setattr(asyncio, "create_subprocess_exec", nonzero)
    with pytest.raises(WorkerError) as error:
        await runner.render("digraph {}")
    assert error.value.code == "internal_error"

    async def invalid_json(*args: Any, **kwargs: Any) -> FakeProcess:
        del args, kwargs
        return FakeProcess(stdout=b"not-json")

    monkeypatch.setattr(asyncio, "create_subprocess_exec", invalid_json)
    with pytest.raises(WorkerError) as invalid:
        await runner.render("digraph {}")
    assert invalid.value.code == "ai_output_invalid"

    async def non_object(*args: Any, **kwargs: Any) -> FakeProcess:
        del args, kwargs
        return FakeProcess(stdout=b"[]")

    monkeypatch.setattr(asyncio, "create_subprocess_exec", non_object)
    with pytest.raises(WorkerError) as non_dict:
        await runner.render("digraph {}")
    assert non_dict.value.code == "ai_output_invalid"

    timed_out = FakeProcess(error=TimeoutError("slow"))

    async def timeout(*args: Any, **kwargs: Any) -> FakeProcess:
        del args, kwargs
        return timed_out

    monkeypatch.setattr(asyncio, "create_subprocess_exec", timeout)
    with pytest.raises(WorkerError) as timeout_error:
        await runner.render("digraph {}")
    assert timeout_error.value.code == "ai_job_timeout"
    assert timed_out.killed is True
