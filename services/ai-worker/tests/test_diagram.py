from __future__ import annotations

import asyncio
import itertools
import shutil
from typing import Any

import pytest

from conftest import BOARD_ID, JOB_ID, USER_ID, make_config, make_job
from feature_fakes import FakeBoardSync, FakeDotRunner, FakeInternalApi, make_runner
from mirro_worker.errors import WorkerError
from mirro_worker.features import build_features
from mirro_worker.gen.sync.v1 import sync_pb2
from mirro_worker.layout.graphviz import (
    DotRunner,
    SubprocessDotRunner,
    build_dot,
    layout_diagram,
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
    assert "subgraph cluster_0" in source
    assert 'label="Backend"' in source
    assert 'label="Client \\"web\\""' in source
    assert "shape=box" in source
    assert "shape=ellipse" in source
    assert "n0 -> n1" in source
    assert '[label="HTTPS"]' in source
    assert "n1 -> n2;" in source


def test_layout_diagram_scales_flips_and_places_at_origin() -> None:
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
    width = 72.0 * 1.33
    height = 36.0 * 1.33
    assert first.x == pytest.approx(10.0)
    assert first.y == pytest.approx(20.0)
    assert first.w == pytest.approx(width)
    assert first.h == pytest.approx(height)
    assert first.kind == "rect"
    assert second.kind == "ellipse"
    assert second.x == pytest.approx(10.0 + 144.0 * 1.33)
    assert second.y == pytest.approx(20.0)
    edge = layout.edges[0]
    assert edge.source_id == first.id
    assert edge.target_id == second.id
    assert (edge.source_anchor, edge.target_anchor) == ("right", "left")
    assert edge.source_x == pytest.approx(first.x + first.w)
    assert edge.target_x == pytest.approx(second.x)
    assert edge.x == pytest.approx(first.x + first.w)
    assert edge.w == pytest.approx(second.x - (first.x + first.w))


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
    assert frame.x == pytest.approx(0.0)
    assert frame.y == pytest.approx(0.0)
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
        + 48.0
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
    assert "rankdir=LR" in dot.sources[0]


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
    dot_json = await runner.render(build_dot(graph))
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
