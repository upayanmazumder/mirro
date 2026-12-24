from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from mirro_worker.layout.graphviz import DiagramLayout, EdgeObject

# A wide screen reads best at about this width to height ratio.
TARGET_ASPECT = 1.6
# Connectors end on node borders. Shrinking the boxes keeps those touches from counting.
BORDER_TOLERANCE = 1.0

Point = tuple[float, float]


@dataclass(frozen=True, slots=True)
class _Box:
    x: float
    y: float
    w: float
    h: float


def layout_score(layout: DiagramLayout) -> tuple[int, int, float]:
    """Rank a layout. A smaller tuple is cleaner.

    First come the connectors that cut through a foreign node and the frames that
    cover a foreign node or frame. Then come the connector pairs that cross. The
    last item is the distance of the diagram's shape from a wide screen.
    """
    nodes = {
        node.id: _shrunk(_Box(node.x, node.y, node.w, node.h)) for node in layout.nodes
    }
    frames = {
        frame.id: _shrunk(_Box(frame.x, frame.y, frame.w, frame.h))
        for frame in layout.frames
    }
    blocked = 0
    for edge in layout.edges:
        start, end = _segment(edge)
        for node_id, box in nodes.items():
            if node_id in (edge.source_id, edge.target_id):
                continue
            blocked += _segment_hits_box(start, end, box)
    for frame_id, frame in frames.items():
        for node in layout.nodes:
            if node.parent != frame_id:
                blocked += _boxes_overlap(frame, nodes[node.id])
    frame_ids = list(frames)
    for index, first in enumerate(frame_ids):
        for second in frame_ids[index + 1 :]:
            blocked += _boxes_overlap(frames[first], frames[second])
    return blocked, _crossings(layout.edges), _aspect_penalty(layout)


def _shrunk(box: _Box) -> _Box:
    return _Box(
        box.x + BORDER_TOLERANCE,
        box.y + BORDER_TOLERANCE,
        max(0.0, box.w - 2 * BORDER_TOLERANCE),
        max(0.0, box.h - 2 * BORDER_TOLERANCE),
    )


def _segment(edge: EdgeObject) -> tuple[Point, Point]:
    return (edge.source_x, edge.source_y), (edge.target_x, edge.target_y)


def _boxes_overlap(a: _Box, b: _Box) -> int:
    return int(
        a.x < b.x + b.w and b.x < a.x + a.w and a.y < b.y + b.h and b.y < a.y + a.h
    )


def _segment_hits_box(start: Point, end: Point, box: _Box) -> int:
    if _inside(start, box) or _inside(end, box):
        return 1
    corners = (
        (box.x, box.y),
        (box.x + box.w, box.y),
        (box.x + box.w, box.y + box.h),
        (box.x, box.y + box.h),
    )
    for index, corner in enumerate(corners):
        if _segments_cross(start, end, corner, corners[(index + 1) % 4]):
            return 1
    return 0


def _inside(point: Point, box: _Box) -> bool:
    return box.x < point[0] < box.x + box.w and box.y < point[1] < box.y + box.h


def _cross(origin: Point, a: Point, b: Point) -> float:
    return (a[0] - origin[0]) * (b[1] - origin[1]) - (a[1] - origin[1]) * (
        b[0] - origin[0]
    )


def _segments_cross(a: Point, b: Point, c: Point, d: Point) -> bool:
    """True when the segments cross at one point. Touching ends do not count."""
    first = _cross(a, b, c)
    second = _cross(a, b, d)
    third = _cross(c, d, a)
    fourth = _cross(c, d, b)
    return first * second < 0 and third * fourth < 0


def _crossings(edges: Sequence[EdgeObject]) -> int:
    count = 0
    for index, first in enumerate(edges):
        ends = {first.source_id, first.target_id}
        for second in edges[index + 1 :]:
            if ends & {second.source_id, second.target_id}:
                continue
            if _segments_cross(*_segment(first), *_segment(second)):
                count += 1
    return count


def _aspect_penalty(layout: DiagramLayout) -> float:
    boxes = [(o.x, o.y, o.w, o.h) for o in (*layout.nodes, *layout.frames)]
    if not boxes:
        return 0.0
    width = max(x + w for x, _, w, _ in boxes) - min(x for x, _, _, _ in boxes)
    height = max(y + h for _, y, _, h in boxes) - min(y for _, y, _, _ in boxes)
    if width <= 0 or height <= 0:
        return 0.0
    return abs(math.log(width / height / TARGET_ASPECT))
