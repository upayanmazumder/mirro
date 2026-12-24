from __future__ import annotations

import asyncio
import json
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Literal, Protocol, cast

from mirro_worker.errors import WorkerError
from mirro_worker.layout.grid import Box, view_origin
from mirro_worker.layout.text_metrics import NodeSize, node_size

DOT_TIMEOUT_SECONDS = 10.0
DOT_SCALE = 1.33
POINTS_PER_INCH = 72.0
FRAME_PADDING = 24.0
# The board draws a frame title at the top left, inside the frame.
FRAME_TOP_PADDING = 48.0
MAX_CREATED_OBJECTS = 40
RECT_KINDS = ("service", "client", "external")
# Same colours as the seeded URL shortener diagram. External and queue nodes have
# no seeded example. They use the peach and yellow of the same palette.
NODE_FILLS = {
    "client": "#B8D8FF",
    "service": "#B6E8C8",
    "external": "#FFD3B6",
    "queue": "#FFE38A",
    "datastore": "#D9C9FF",
}
# Gaps in Graphviz points. The board shows them 1.33 times larger.
NODE_SEPARATION_INCHES = 0.75
RANK_SEPARATION_INCHES = 1.2
# A wider gap makes a left to right layout taller. That keeps a long chain
# under a wide-screen shape when a top down layout would collide.
WIDE_NODE_SEPARATION_INCHES = NODE_SEPARATION_INCHES * 1.5
CLUSTER_MARGIN_POINTS = 24
# The board draws connector labels at 16 px. That is 12 pt in Graphviz units.
EDGE_FONT_SIZE = 12
CLUSTER_FONT_SIZE = 14

RankDir = Literal["LR", "TB"]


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
    fill: str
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


def _is_rect(node: GraphNode) -> bool:
    return node.kind in RECT_KINDS


def node_sizes(graph: DiagramGraphLike) -> dict[str, NodeSize]:
    """Size every node for its label. Keys are the Graphviz aliases."""
    return {
        f"n{index}": node_size(node.label, ellipse=not _is_rect(node))
        for index, node in enumerate(graph.nodes)
    }


def build_dot(
    graph: DiagramGraphLike,
    rankdir: RankDir = "LR",
    node_separation: float = NODE_SEPARATION_INCHES,
) -> str:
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
    sizes = node_sizes(graph)
    lines = [
        "digraph mirro {",
        f"  graph [rankdir={rankdir}, nodesep={node_separation}, "
        f"ranksep={RANK_SEPARATION_INCHES}];",
        "  node [fixedsize=true];",
        f'  edge [fontname="Helvetica", fontsize={EDGE_FONT_SIZE}];',
    ]
    for cluster_index, group in enumerate(group_order):
        lines.append(f"  subgraph cluster_{cluster_index} {{")
        lines.append(f"    label={_quote(group)};")
        lines.append(f"    fontsize={CLUSTER_FONT_SIZE};")
        lines.append(f"    margin={CLUSTER_MARGIN_POINTS};")
        for alias in grouped[group]:
            node = _node_by_alias(graph.nodes, aliases, alias)
            lines.append(f"    {_node_statement(alias, node, sizes[alias])};")
        lines.append("  }")
    for node in side_nodes:
        alias = aliases[node.id]
        lines.append(f"  {_node_statement(alias, node, sizes[alias])};")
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


def _node_statement(alias: str, node: GraphNode, size: NodeSize) -> str:
    shape = "box" if _is_rect(node) else "ellipse"
    # The board draws the text. Graphviz only needs the fixed box.
    width = size.w / DOT_SCALE / POINTS_PER_INCH
    height = size.h / DOT_SCALE / POINTS_PER_INCH
    return f'{alias} [label="", shape={shape}, width={width:.4f}, height={height:.4f}]'


def layout_diagram(
    graph: DiagramGraphLike,
    dot_json: dict[str, Any],
    origin_x: float,
    origin_y: float,
    id_factory: Callable[[], str],
    *,
    max_created: int = MAX_CREATED_OBJECTS,
    occupied: Sequence[Box] = (),
) -> DiagramLayout:
    """Turn Graphviz positions into board objects.

    The origin is the centre of the person's view. The diagram is centred there and
    moves only as far as needed to avoid the occupied boxes.
    """
    aliases = {node.id: f"n{index}" for index, node in enumerate(graph.nodes)}
    rects = _parse_node_rects(dot_json, node_sizes(graph))
    for node in graph.nodes:
        if aliases[node.id] not in rects:
            raise WorkerError("ai_output_invalid")

    group_order: list[str] = []
    for node in graph.nodes:
        if node.group and node.group not in group_order:
            group_order.append(node.group)
    cluster_rects = _parse_cluster_rects(dot_json)
    group_rects: dict[str, _Rect] = {}
    for index, group in enumerate(group_order):
        members = [
            rects[aliases[node.id]] for node in graph.nodes if node.group == group
        ]
        padded = _bounds(members, FRAME_PADDING, FRAME_TOP_PADDING)
        cluster = cluster_rects.get(f"cluster_{index}")
        group_rects[group] = padded if cluster is None else _union(padded, cluster)

    all_rects = list(rects.values()) + list(group_rects.values())
    min_x = min(rect.x for rect in all_rects)
    min_y = min(rect.y for rect in all_rects)
    width = max(rect.x + rect.w for rect in all_rects) - min_x
    height = max(rect.y + rect.h for rect in all_rects) - min_y
    left, top = view_origin(origin_x, origin_y, width, height, occupied)
    dx = left - min_x
    dy = top - min_y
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
            kind="rect" if _is_rect(node) else "ellipse",
            fill=NODE_FILLS[node.kind],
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


def _parse_node_rects(
    dot_json: dict[str, Any], sizes: dict[str, NodeSize]
) -> dict[str, _Rect]:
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
    for alias, size in sizes.items():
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
        # Graphviz only places the centre. The size comes from the label.
        rects[alias] = _Rect(
            x=center_x * DOT_SCALE - size.w / 2,
            y=-center_y * DOT_SCALE - size.h / 2,
            w=size.w,
            h=size.h,
        )
    return rects


def _parse_cluster_rects(dot_json: dict[str, Any]) -> dict[str, _Rect]:
    """Read each frame's box from Graphviz. Skip a cluster without a usable box."""
    raw_objects = dot_json.get("objects")
    if not isinstance(raw_objects, list):
        return {}
    rects: dict[str, _Rect] = {}
    for raw in cast(list[Any], raw_objects):
        if not isinstance(raw, dict):
            continue
        item = cast(dict[str, Any], raw)
        name = item.get("name")
        bb = item.get("bb")
        if not isinstance(name, str) or not name.startswith("cluster_"):
            continue
        if not isinstance(bb, str):
            continue
        try:
            llx, lly, urx, ury = (float(part) for part in bb.split(","))
        except ValueError:
            continue
        # Graphviz counts y upwards from the bottom. The board counts downwards.
        rects[name] = _Rect(
            x=llx * DOT_SCALE,
            y=-ury * DOT_SCALE,
            w=(urx - llx) * DOT_SCALE,
            h=(ury - lly) * DOT_SCALE,
        )
    return rects


def _parse_pos(value: str) -> tuple[float, float]:
    cleaned = value.removesuffix("!")
    parts = cleaned.split(",")
    if len(parts) != 2:
        raise ValueError("invalid dot position")
    return float(parts[0]), float(parts[1])


def _bounds(rects: Sequence[_Rect], padding: float, top_padding: float) -> _Rect:
    min_x = min(rect.x for rect in rects) - padding
    min_y = min(rect.y for rect in rects) - top_padding
    max_x = max(rect.x + rect.w for rect in rects) + padding
    max_y = max(rect.y + rect.h for rect in rects) + padding
    return _Rect(min_x, min_y, max_x - min_x, max_y - min_y)


def _union(a: _Rect, b: _Rect) -> _Rect:
    min_x = min(a.x, b.x)
    min_y = min(a.y, b.y)
    return _Rect(
        min_x,
        min_y,
        max(a.x + a.w, b.x + b.w) - min_x,
        max(a.y + a.h, b.y + b.h) - min_y,
    )


def _edge_endpoints(
    source: _Rect, target: _Rect
) -> tuple[str, str, tuple[float, float], tuple[float, float]]:
    """Attach the connector to the two sides that face each other."""
    dx = target.cx - source.cx
    dy = target.cy - source.cy
    if abs(dx) >= abs(dy):
        source_anchor, target_anchor = (
            ("right", "left") if dx >= 0 else ("left", "right")
        )
    else:
        source_anchor, target_anchor = (
            ("bottom", "top") if dy >= 0 else ("top", "bottom")
        )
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
