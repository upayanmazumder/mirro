from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache

GRID_GAP = 24.0
FRAME_GAP = 120.0
# A diagram searches for free space in steps of this size, out to this many steps.
VIEW_STEP = 64.0
VIEW_MAX_RINGS = 30
FRAME_PADDING = 24.0
SUMMARY_FRAME_WIDTH = 480.0
SUMMARY_STICKY_WIDTH = 204.0
SUMMARY_STICKY_HEIGHT = 120.0
SUMMARY_MIN_TEXT_HEIGHT = 120.0
SUMMARY_CHARS_PER_LINE = 60
SUMMARY_LINE_HEIGHT = 24.0
SUMMARY_STICKY_COLUMNS = 2


@dataclass(frozen=True, slots=True)
class Box:
    x: float
    y: float
    w: float
    h: float

    @property
    def max_x(self) -> float:
        return self.x + self.w

    @property
    def max_y(self) -> float:
        return self.y + self.h


@dataclass(frozen=True, slots=True)
class GridNote:
    id: str
    w: float
    h: float


@dataclass(frozen=True, slots=True)
class FrameSlot:
    index: int
    label: str
    x: float
    y: float
    w: float
    h: float


@dataclass(frozen=True, slots=True)
class NoteSlot:
    object_id: str
    frame_index: int
    x: float
    y: float


@dataclass(frozen=True, slots=True)
class ClusterLayout:
    frames: tuple[FrameSlot, ...]
    notes: tuple[NoteSlot, ...]


@dataclass(frozen=True, slots=True)
class SummaryLayout:
    frame: Box
    text: Box
    actions: tuple[Box, ...]


def boxes_overlap(a: Box, b: Box, gap: float = 0.0) -> bool:
    return (
        a.x < b.max_x + gap
        and b.x < a.max_x + gap
        and a.y < b.max_y + gap
        and b.y < a.max_y + gap
    )


def free_origin(
    x: float,
    y: float,
    width: float,
    height: float,
    occupied: Sequence[Box],
) -> tuple[float, float]:
    """Keep the requested origin when the area is free.

    Otherwise use the summary rule: start to the right of all existing objects,
    aligned with their top edge.
    """
    wanted = Box(x, y, width, height)
    if not any(boxes_overlap(wanted, box, GRID_GAP) for box in occupied):
        return x, y
    return (
        max(box.max_x for box in occupied) + FRAME_GAP,
        min(box.y for box in occupied),
    )


@lru_cache(maxsize=1)
def _view_offsets() -> tuple[tuple[int, int], ...]:
    """Every step offset within the search area, nearest first, in a fixed order."""
    offsets = [
        (dx, dy)
        for dx in range(-VIEW_MAX_RINGS, VIEW_MAX_RINGS + 1)
        for dy in range(-VIEW_MAX_RINGS, VIEW_MAX_RINGS + 1)
        if (dx, dy) != (0, 0)
    ]
    offsets.sort(
        key=lambda offset: (offset[0] ** 2 + offset[1] ** 2, offset[1], offset[0])
    )
    return tuple(offsets)


def view_origin(
    center_x: float,
    center_y: float,
    width: float,
    height: float,
    occupied: Sequence[Box],
) -> tuple[float, float]:
    """Return the top left corner for a box centred on the person's view.

    Keep the centred spot when it is free. Otherwise take the nearest free spot
    on a grid of steps around it. When the whole area is busy, use the summary
    rule from `free_origin`.
    """
    start_x = center_x - width / 2
    start_y = center_y - height / 2
    if not any(
        boxes_overlap(Box(start_x, start_y, width, height), box, GRID_GAP)
        for box in occupied
    ):
        return start_x, start_y
    for dx, dy in _view_offsets():
        x = start_x + dx * VIEW_STEP
        y = start_y + dy * VIEW_STEP
        candidate = Box(x, y, width, height)
        if not any(boxes_overlap(candidate, box, GRID_GAP) for box in occupied):
            return x, y
    return free_origin(start_x, start_y, width, height, occupied)


def grid_columns(count: int) -> int:
    return max(1, math.ceil(math.sqrt(count)))


def grid_positions(
    count: int,
    origin_x: float,
    origin_y: float,
    cell_w: float,
    cell_h: float,
    *,
    columns: int | None = None,
) -> list[tuple[float, float]]:
    cols = columns if columns is not None and columns > 0 else grid_columns(count)
    positions: list[tuple[float, float]] = []
    for index in range(count):
        row, col = divmod(index, cols)
        x = origin_x + col * (cell_w + GRID_GAP)
        y = origin_y + row * (cell_h + GRID_GAP)
        positions.append((x, y))
    return positions


def layout_cluster(
    selection: Box,
    clusters: Sequence[Sequence[GridNote]],
    labels: Sequence[str],
) -> ClusterLayout:
    frames: list[FrameSlot] = []
    notes: list[NoteSlot] = []
    cursor_x = selection.max_x + FRAME_GAP
    for index, (cluster, label) in enumerate(zip(clusters, labels, strict=True)):
        if not cluster:
            continue
        max_w = max(note.w for note in cluster)
        max_h = max(note.h for note in cluster)
        cols = grid_columns(len(cluster))
        rows = math.ceil(len(cluster) / cols)
        width = FRAME_PADDING * 2 + cols * max_w + (cols - 1) * GRID_GAP
        height = FRAME_PADDING * 2 + rows * max_h + (rows - 1) * GRID_GAP
        frames.append(
            FrameSlot(
                index=index,
                label=label,
                x=cursor_x,
                y=selection.y,
                w=width,
                h=height,
            )
        )
        positions = grid_positions(
            len(cluster),
            cursor_x + FRAME_PADDING,
            selection.y + FRAME_PADDING,
            max_w,
            max_h,
            columns=cols,
        )
        for note, (x, y) in zip(cluster, positions, strict=True):
            notes.append(
                NoteSlot(
                    object_id=note.id,
                    frame_index=index,
                    x=x,
                    y=y,
                )
            )
        cursor_x += width + FRAME_GAP
    return ClusterLayout(frames=tuple(frames), notes=tuple(notes))


def summary_text_height(summary: str) -> float:
    lines = max(1, math.ceil(len(summary) / SUMMARY_CHARS_PER_LINE))
    return max(
        SUMMARY_MIN_TEXT_HEIGHT,
        FRAME_PADDING * 2 + lines * SUMMARY_LINE_HEIGHT,
    )


def layout_summary(
    bounds: Box | None,
    summary: str,
    action_items: Sequence[str],
) -> SummaryLayout:
    anchor = bounds if bounds is not None else Box(0.0, 0.0, 0.0, 0.0)
    frame_x = anchor.max_x + FRAME_GAP
    frame_y = anchor.y
    inner_width = SUMMARY_FRAME_WIDTH - FRAME_PADDING * 2
    text_height = summary_text_height(summary)
    rows = math.ceil(len(action_items) / SUMMARY_STICKY_COLUMNS)
    action_height = (
        GRID_GAP + rows * SUMMARY_STICKY_HEIGHT + (rows - 1) * GRID_GAP
        if action_items
        else 0.0
    )
    frame_height = FRAME_PADDING * 2 + text_height + action_height
    frame = Box(frame_x, frame_y, SUMMARY_FRAME_WIDTH, frame_height)
    text = Box(
        frame_x + FRAME_PADDING,
        frame_y + FRAME_PADDING,
        inner_width,
        text_height,
    )
    actions: list[Box] = []
    actions_y = text.y + text_height + GRID_GAP
    for index in range(len(action_items)):
        row, col = divmod(index, SUMMARY_STICKY_COLUMNS)
        actions.append(
            Box(
                frame_x + FRAME_PADDING + col * (SUMMARY_STICKY_WIDTH + GRID_GAP),
                actions_y + row * (SUMMARY_STICKY_HEIGHT + GRID_GAP),
                SUMMARY_STICKY_WIDTH,
                SUMMARY_STICKY_HEIGHT,
            )
        )
    return SummaryLayout(frame=frame, text=text, actions=tuple(actions))
