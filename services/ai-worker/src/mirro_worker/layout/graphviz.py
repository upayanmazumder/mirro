from __future__ import annotations

import asyncio
import json
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Protocol, cast

from mirro_worker.errors import WorkerError

DOT_TIMEOUT_SECONDS = 10.0
DOT_SCALE = 1.33
POINTS_PER_INCH = 72.0
FRAME_PADDING = 24.0
MAX_CREATED_OBJECTS = 40
DEFAULT_WIDTH_INCHES = 0.75
DEFAULT_HEIGHT_INCHES = 0.5
RECT_KINDS = ("service", "client", "external")


class GraphNode(Protocol):
    @property
    def id(self) -> str: ...
    @property
    def label(self) -> str: ...
    @property
    def kind(self) -> str: ...
    @property
    def group(self) -> str | None: ...


class GraphEdge(Protocol):
    @property
    def source(self) -> str: ...
    @property
    def target(self) -> str: ...
    @property
    def label(self) -> str | None: ...


class DiagramGraphLike(Protocol):
    @property
    def nodes(self) -> Sequence[GraphNode]: ...
    @property
    def edges(self) -> Sequence[GraphEdge]: ...


class DotRunner(Protocol):
    async def render(self, dot_source: str) -> dict[str, Any]: ...


@dataclass(frozen=True, slots=True)
class FrameObject:
    id: str
    text: str
    x: float
    y: float
    w: float
    h: float


@dataclass(frozen=True, slots=True)
class NodeObject:
    id: str
    kind: str
    text: str
    x: float
    y: float
    w: float
    h: float
    parent: str | None


@dataclass(frozen=True, slots=True)
class EdgeObject:
    id: str
    source_id: str
    source_anchor: str
    source_x: float
    source_y: float
    target_id: str
    target_anchor: str
    target_x: float
    target_y: float
    x: float
    y: float
    w: float
    h: float
    text: str


@dataclass(frozen=True, slots=True)
class DiagramLayout:
    frames: tuple[FrameObject, ...]
    nodes: tuple[NodeObject, ...]
    edges: tuple[EdgeObject, ...]


@dataclass(frozen=True, slots=True)
class _Rect:
    x: float
    y: float
    w: float
    h: float

    @property
    def cx(self) -> float:
        return self.x + self.w / 2

    @property
    def cy(self) -> float:
        return self.y + self.h / 2

    def shifted(self, dx: float, dy: float) -> _Rect:
        return _Rect(self.x + dx, self.y + dy, self.w, self.h)


class SubprocessDotRunner:
    async def render(self, dot_source: str) -> dict[str, Any]:
        process = await asyncio.create_subprocess_exec(
            "dot",
            "-Tjson",
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            stdout, _ = await asyncio.wait_for(
                process.communicate(dot_source.encode("utf-8")),
                timeout=DOT_TIMEOUT_SECONDS,
            )
        except TimeoutError as exc:
            process.kill()
            await process.wait()
            raise WorkerError("ai_job_timeout", cause=exc) from exc
        if process.returncode != 0:
            raise WorkerError("internal_error")
        try:
            payload: object = json.loads(stdout.decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise WorkerError("ai_output_invalid", cause=exc) from exc
        if not isinstance(payload, dict):
            raise WorkerError("ai_output_invalid")
        return cast(dict[str, Any], payload)


def _quote(value: str) -> str:
    escaped = value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
    return f'"{escaped}"'


def build_dot(graph: DiagramGraphLike) -> str:
    aliases: dict[str, str] = {}
    group_order: list[str] = []
    side_nodes: list[GraphNode] = []
    grouped: dict[str, list[str]] = {}
    for index, node in enumerate(graph.nodes):
        alias = f"n{index}"
        aliases[node.id] = alias
        if node.group:
            if node.group not in grouped:
                grouped[node.group] = []
                group_order.append(node.group)
            grouped[node.group].append(alias)
        else:
            side_nodes.append(node)
    lines = [
        "digraph mirro {",
        "  graph [rankdir=LR, nodesep=0.4, ranksep=0.6];",
        '  node [fontname="Helvetica", fontsize=12];',
        '  edge [fontname="Helvetica", fontsize=10];',
    ]
    for cluster_index, group in enumerate(group_order):
        lines.append(f"  subgraph cluster_{cluster_index} {{")
        lines.append(f"    label={_quote(group)};")
        for alias in grouped[group]:
            node = _node_by_alias(graph.nodes, aliases, alias)
            lines.append(f"    {_node_statement(alias, node)};")
        lines.append("  }")
    for node in side_nodes:
        alias = aliases[node.id]
        lines.append(f"  {_node_statement(alias, node)};")
    for edge in graph.edges:
        source = aliases.get(edge.source)
        target = aliases.get(edge.target)
        if source is None or target is None:
            continue
        label = f" [label={_quote(edge.label)}]" if edge.label else ""
        lines.append(f"  {source} -> {target}{label};")
    lines.append("}")
    return "\n".join(lines)


def _node_by_alias(
    nodes: Sequence[GraphNode], aliases: dict[str, str], alias: str
) -> GraphNode:
    for node in nodes:
        if aliases.get(node.id) == alias:
            return node
    raise WorkerError("internal_error")


def _node_statement(alias: str, node: GraphNode) -> str:
    shape = "box" if node.kind in RECT_KINDS else "ellipse"
    return f"{alias} [label={_quote(node.label)}, shape={shape}]"


def layout_diagram(
    graph: DiagramGraphLike,
    dot_json: dict[str, Any],
    origin_x: float,
    origin_y: float,
    id_factory: Callable[[], str],
    *,
    max_created: int = MAX_CREATED_OBJECTS,
) -> DiagramLayout:
    aliases = {node.id: f"n{index}" for index, node in enumerate(graph.nodes)}
    rects = _parse_node_rects(dot_json, list(aliases.values()))
    for node in graph.nodes:
        if aliases[node.id] not in rects:
            raise WorkerError("ai_output_invalid")

    group_order: list[str] = []
    for node in graph.nodes:
        if node.group and node.group not in group_order:
            group_order.append(node.group)
    group_rects: dict[str, _Rect] = {}
    for group in group_order:
        members = [
            rects[aliases[node.id]] for node in graph.nodes if node.group == group
        ]
        group_rects[group] = _bounds(members, FRAME_PADDING)

    all_rects = list(rects.values()) + list(group_rects.values())
    min_x = min(rect.x for rect in all_rects)
    min_y = min(rect.y for rect in all_rects)
    dx = origin_x - min_x
    dy = origin_y - min_y
    rects = {key: rect.shifted(dx, dy) for key, rect in rects.items()}
    group_rects = {key: rect.shifted(dx, dy) for key, rect in group_rects.items()}

    frame_ids = {group: id_factory() for group in group_order}
    node_ids = {node.id: id_factory() for node in graph.nodes}
    frames = tuple(
        FrameObject(
            id=frame_ids[group],
            text=group,
            x=group_rects[group].x,
            y=group_rects[group].y,
            w=group_rects[group].w,
            h=group_rects[group].h,
        )
        for group in group_order
    )
    nodes = tuple(
        NodeObject(
            id=node_ids[node.id],
            kind="rect" if node.kind in RECT_KINDS else "ellipse",
            text=node.label,
            x=rects[aliases[node.id]].x,
            y=rects[aliases[node.id]].y,
            w=rects[aliases[node.id]].w,
            h=rects[aliases[node.id]].h,
            parent=frame_ids.get(node.group) if node.group else None,
        )
        for node in graph.nodes
    )
    if len(frames) + len(nodes) > max_created:
        raise WorkerError("ai_output_invalid")
    remaining = max_created - len(frames) - len(nodes)
    edges: list[EdgeObject] = []
    for edge in graph.edges:
        if len(edges) >= remaining:
            break
        source_rect = rects.get(aliases.get(edge.source, ""))
        target_rect = rects.get(aliases.get(edge.target, ""))
        if source_rect is None or target_rect is None:
            continue
        source_anchor, target_anchor, start, end = _edge_endpoints(
            source_rect, target_rect
        )
        x = min(start[0], end[0])
        y = min(start[1], end[1])
        edges.append(
            EdgeObject(
                id=id_factory(),
                source_id=node_ids[edge.source],
                source_anchor=source_anchor,
                source_x=start[0],
                source_y=start[1],
                target_id=node_ids[edge.target],
                target_anchor=target_anchor,
                target_x=end[0],
                target_y=end[1],
                x=x,
                y=y,
                w=abs(end[0] - start[0]),
                h=abs(end[1] - start[1]),
                text=edge.label or "",
            )
        )
    return DiagramLayout(frames=frames, nodes=nodes, edges=tuple(edges))


def _parse_node_rects(dot_json: dict[str, Any], aliases: list[str]) -> dict[str, _Rect]:
    raw_objects = dot_json.get("objects")
    if not isinstance(raw_objects, list):
        raise WorkerError("ai_output_invalid")
    by_name: dict[str, dict[str, Any]] = {}
    for raw in cast(list[Any], raw_objects):
        if not isinstance(raw, dict):
            continue
        item = cast(dict[str, Any], raw)
        name = item.get("name")
        if isinstance(name, str):
            by_name[name] = item
    rects: dict[str, _Rect] = {}
    for alias in aliases:
        item = by_name.get(alias)
        if item is None:
            continue
        pos = item.get("pos")
        if not isinstance(pos, str):
            raise WorkerError("ai_output_invalid")
        try:
            center_x, center_y = _parse_pos(pos)
        except ValueError as exc:
            raise WorkerError("ai_output_invalid", cause=exc) from exc
        width = _number(item.get("width"), DEFAULT_WIDTH_INCHES)
        height = _number(item.get("height"), DEFAULT_HEIGHT_INCHES)
        width_px = width * POINTS_PER_INCH * DOT_SCALE
        height_px = height * POINTS_PER_INCH * DOT_SCALE
        rects[alias] = _Rect(
            x=center_x * DOT_SCALE - width_px / 2,
            y=-center_y * DOT_SCALE - height_px / 2,
            w=width_px,
            h=height_px,
        )
    return rects


def _parse_pos(value: str) -> tuple[float, float]:
    cleaned = value.removesuffix("!")
    parts = cleaned.split(",")
    if len(parts) != 2:
        raise ValueError("invalid dot position")
    return float(parts[0]), float(parts[1])


def _number(value: Any, default: float) -> float:
    if isinstance(value, int | float):
        return float(value)
    return default


def _bounds(rects: Sequence[_Rect], padding: float) -> _Rect:
    min_x = min(rect.x for rect in rects) - padding
    min_y = min(rect.y for rect in rects) - padding
    max_x = max(rect.x + rect.w for rect in rects) + padding
    max_y = max(rect.y + rect.h for rect in rects) + padding
    return _Rect(min_x, min_y, max_x - min_x, max_y - min_y)


def _edge_endpoints(
    source: _Rect, target: _Rect
) -> tuple[str, str, tuple[float, float], tuple[float, float]]:
    if target.cx >= source.cx:
        source_anchor = "right"
        target_anchor = "left"
    else:
        source_anchor = "left"
        target_anchor = "right"
    return (
        source_anchor,
        target_anchor,
        _anchor_point(source, source_anchor),
        _anchor_point(target, target_anchor),
    )


def _anchor_point(rect: _Rect, anchor: str) -> tuple[float, float]:
    if anchor == "top":
        return rect.cx, rect.y
    if anchor == "right":
        return rect.x + rect.w, rect.cy
    if anchor == "bottom":
        return rect.cx, rect.y + rect.h
    if anchor == "left":
        return rect.x, rect.cy
    return rect.cx, rect.cy
