from __future__ import annotations

import pytest

from mirro_worker.layout.graphviz import (
    DiagramLayout,
    EdgeObject,
    FrameObject,
    NodeObject,
)
from mirro_worker.layout.grid import (
    FRAME_GAP,
    GRID_GAP,
    VIEW_MAX_RINGS,
    VIEW_STEP,
    Box,
    boxes_overlap,
    view_origin,
)
from mirro_worker.layout.score import layout_score


def test_view_origin_keeps_the_view_centre_when_it_is_free() -> None:
    assert view_origin(100.0, 100.0, 100.0, 50.0, ()) == (50.0, 75.0)
    far = [Box(1000.0, 1000.0, 50.0, 50.0)]
    assert view_origin(100.0, 100.0, 100.0, 50.0, far) == (50.0, 75.0)


def test_view_origin_moves_to_the_nearest_free_spot_not_past_the_content() -> None:
    band = Box(-500.0, 60.0, 1000.0, 80.0)
    x, y = view_origin(100.0, 100.0, 100.0, 50.0, [band])
    assert x == pytest.approx(50.0)
    # One step is too little. Two steps clear the band, and up wins the tie.
    assert y == pytest.approx(75.0 - 2 * VIEW_STEP)
    assert not boxes_overlap(Box(x, y, 100.0, 50.0), band, GRID_GAP)


def test_view_origin_falls_back_to_the_right_of_all_content_when_area_is_full() -> None:
    reach = VIEW_MAX_RINGS * VIEW_STEP + 500.0
    wall = Box(-reach, -reach, 2 * reach, 2 * reach)
    x, y = view_origin(0.0, 0.0, 100.0, 50.0, [wall])
    assert x == pytest.approx(wall.max_x + FRAME_GAP)
    assert y == pytest.approx(wall.y)


def node(node_id: str, x: float, y: float, parent: str | None = None) -> NodeObject:
    return NodeObject(
        id=node_id,
        kind="rect",
        fill="#fff",
        text=node_id,
        x=x,
        y=y,
        w=100.0,
        h=50.0,
        parent=parent,
    )


def edge(source: NodeObject, target: NodeObject) -> EdgeObject:
    sx, sy = source.x + source.w, source.y + source.h / 2
    tx, ty = target.x, target.y + target.h / 2
    return EdgeObject(
        id=f"{source.id}-{target.id}",
        source_id=source.id,
        source_anchor="right",
        source_x=sx,
        source_y=sy,
        target_id=target.id,
        target_anchor="left",
        target_x=tx,
        target_y=ty,
        x=min(sx, tx),
        y=min(sy, ty),
        w=abs(tx - sx),
        h=abs(ty - sy),
        text="",
    )


def test_score_counts_connectors_through_foreign_nodes() -> None:
    a, b, c = node("a", 0, 0), node("b", 200, 0), node("c", 400, 0)
    blocked = DiagramLayout(frames=(), nodes=(a, b, c), edges=(edge(a, c),))
    clear_b = node("b", 200, 200)
    clear = DiagramLayout(frames=(), nodes=(a, clear_b, c), edges=(edge(a, c),))
    assert layout_score(blocked)[0] == 1
    assert layout_score(clear)[0] == 0


def test_score_counts_crossing_connectors_without_a_shared_node() -> None:
    a, b = node("a", 0, 0), node("b", 300, 200)
    c, d = node("c", 0, 200), node("d", 300, 0)
    crossing = DiagramLayout(
        frames=(), nodes=(a, b, c, d), edges=(edge(a, b), edge(c, d))
    )
    shared = DiagramLayout(frames=(), nodes=(a, b, c), edges=(edge(a, b), edge(a, c)))
    assert layout_score(crossing)[:2] == (0, 1)
    assert layout_score(shared)[1] == 0


def test_score_counts_frames_over_foreign_nodes_and_frames() -> None:
    inside = node("in", 20, 20, parent="f1")
    outside = node("out", 150, 20)
    frame = FrameObject(id="f1", text="One", x=0, y=0, w=300, h=120)
    assert layout_score(DiagramLayout((frame,), (inside, outside), ()))[0] == 1
    other = FrameObject(id="f2", text="Two", x=250, y=0, w=300, h=120)
    assert layout_score(DiagramLayout((frame, other), (inside,), ()))[0] == 1
    apart = node("in", 20, 20, parent="f1")
    assert layout_score(DiagramLayout((frame,), (apart,), ()))[0] == 0


def test_score_prefers_a_wide_screen_shape() -> None:
    wide = DiagramLayout(
        frames=(), nodes=(node("a", 0, 0), node("b", 200, 0)), edges=()
    )
    tall = DiagramLayout(
        frames=(), nodes=(node("a", 0, 0), node("b", 0, 400)), edges=()
    )
    assert layout_score(wide)[2] < layout_score(tall)[2]
