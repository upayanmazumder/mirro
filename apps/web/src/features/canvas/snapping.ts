import type { Point, Rect } from "@mirro/board-model";

/** The snap distance in screen pixels. Divide by the zoom for canvas units. */
export const SNAP_PIXELS = 8;

/**
 * An equal space between two boxes, for the overlay to draw as a line with its length.
 * On the x axis the line runs from x `from` to x `to` at y `at`. On the y axis it runs down at x `at`.
 */
export interface Gap {
  axis: "x" | "y";
  from: number;
  to: number;
  at: number;
  distance: number;
}

/** Canvas lines that a snap aligned to, and the equal spaces it made, for the overlay to draw. */
export interface Guides {
  x: number | null;
  y: number | null;
  gaps: readonly Gap[];
}

export interface Snap {
  dx: number;
  dy: number;
  guides: Guides;
}

export const NO_GUIDES: Guides = { x: null, y: null, gaps: [] };

/** Spaces that differ by less than this many canvas units count as equal. */
const EQUAL = 0.5;

type Axis = "x" | "y";

/** A box seen along one axis: its extent on the axis and on the other (cross) axis. */
interface Span {
  start: number;
  end: number;
  crossStart: number;
  crossEnd: number;
}

function span(rect: Rect, axis: Axis): Span {
  return axis === "x"
    ? {
        start: rect.x,
        end: rect.x + rect.w,
        crossStart: rect.y,
        crossEnd: rect.y + rect.h,
      }
    : {
        start: rect.y,
        end: rect.y + rect.h,
        crossStart: rect.x,
        crossEnd: rect.x + rect.w,
      };
}

function lines(rect: Rect, axis: Axis): number[] {
  const { start, end } = span(rect, axis);
  return [start, (start + end) / 2, end];
}

/** Finds the smallest offset that puts one moving line on one target line, within the threshold. */
function nearest(
  moving: readonly number[],
  targets: readonly number[],
  threshold: number,
): { offset: number; line: number } | null {
  let best: { offset: number; line: number } | null = null;
  for (const line of targets) {
    for (const value of moving) {
      const offset = line - value;
      if (
        Math.abs(offset) <= threshold &&
        (best === null || Math.abs(offset) < Math.abs(best.offset))
      )
        best = { offset, line };
    }
  }
  return best;
}

function overlaps(a: Span, b: Span): boolean {
  return a.crossStart < b.crossEnd && b.crossStart < a.crossEnd;
}

/** The middle of the cross-axis range that two boxes share, where the gap line goes. */
function middle(a: Span, b: Span): number {
  return (
    (Math.max(a.crossStart, b.crossStart) + Math.min(a.crossEnd, b.crossEnd)) /
    2
  );
}

/** The closest box in the same row (or column) before `of`, ending at or before `limit`. */
function before(of: Span, others: readonly Span[], limit: number): Span | null {
  let best: Span | null = null;
  for (const other of others)
    if (
      other !== of &&
      overlaps(of, other) &&
      other.end <= limit &&
      (best === null || other.end > best.end)
    )
      best = other;
  return best;
}

/** The closest box in the same row (or column) after `of`, starting at or after `limit`. */
function after(of: Span, others: readonly Span[], limit: number): Span | null {
  let best: Span | null = null;
  for (const other of others)
    if (
      other !== of &&
      overlaps(of, other) &&
      other.start >= limit &&
      (best === null || other.start < best.start)
    )
      best = other;
  return best;
}

/** A way to space the moving box evenly: the offset that does it, and the spaces it then shows. */
interface Spacing {
  offset: number;
  pairs: [Span, Span][];
}

/**
 * Equal-spacing options against the nearest neighbor on each side of the moving box.
 * The box can sit halfway between its two neighbors, or continue the space between a neighbor and the next box.
 */
function spacings(
  moving: Span,
  others: readonly Span[],
  threshold: number,
): Spacing[] {
  const shifted = (offset: number): Span => ({
    ...moving,
    start: moving.start + offset,
    end: moving.end + offset,
  });
  const left = before(moving, others, moving.start + threshold);
  const right = after(moving, others, moving.end - threshold);
  const options: Spacing[] = [];
  if (left !== null && right !== null) {
    const offset = (right.start - moving.end - (moving.start - left.end)) / 2;
    const box = shifted(offset);
    if (box.start > left.end && box.end < right.start)
      options.push({
        offset,
        pairs: [
          [left, box],
          [box, right],
        ],
      });
  }
  const farLeft = left === null ? null : before(left, others, left.start);
  if (left !== null && farLeft !== null) {
    const space = left.start - farLeft.end;
    const box = shifted(left.end + space - moving.start);
    if (space > 0)
      options.push({
        offset: box.start - moving.start,
        pairs: [
          [farLeft, left],
          [left, box],
        ],
      });
  }
  const farRight = right === null ? null : after(right, others, right.end);
  if (right !== null && farRight !== null) {
    const space = farRight.start - right.end;
    const box = shifted(right.start - space - moving.end);
    if (space > 0)
      options.push({
        offset: box.start - moving.start,
        pairs: [
          [box, right],
          [right, farRight],
        ],
      });
  }
  return options.filter((option) => Math.abs(option.offset) <= threshold);
}

/**
 * The equal spaces that a box at its final place makes with its neighbors.
 * A spacing option holds the box moved by up to EQUAL, so the lines use the box where it is.
 */
function evenGaps(moving: Span, others: readonly Span[], axis: Axis): Gap[] {
  const seen = new Set<string>();
  const known = new Set(others);
  const actual = (box: Span) => (known.has(box) ? box : moving);
  return spacings(moving, others, EQUAL)
    .flatMap((option) => option.pairs)
    .map(([a, b]): Gap => {
      const first = actual(a);
      const second = actual(b);
      return {
        axis,
        from: first.end,
        to: second.start,
        at: middle(first, second),
        distance: second.start - first.end,
      };
    })
    .filter((gap) => {
      const key = `${gap.axis}|${gap.from}|${gap.to}|${gap.at}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Picks the smallest snap offset on one axis from line alignment and, optionally, equal spacing. */
function snapAxis(
  moving: Rect,
  targets: readonly Rect[],
  threshold: number,
  axis: Axis,
  spacing: boolean,
): { offset: number; line: number | null } {
  const line = nearest(
    lines(moving, axis),
    targets.flatMap((rect) => lines(rect, axis)),
    threshold,
  );
  const space = spacing
    ? spacings(
        span(moving, axis),
        targets.map((rect) => span(rect, axis)),
        threshold,
      ).reduce<number | null>(
        (best, option) =>
          best === null || Math.abs(option.offset) < Math.abs(best)
            ? option.offset
            : best,
        null,
      )
    : null;
  if (
    space !== null &&
    (line === null || Math.abs(space) < Math.abs(line.offset))
  )
    return { offset: space, line: null };
  return { offset: line?.offset ?? 0, line: line?.line ?? null };
}

function snapBox(
  moving: Rect,
  others: Iterable<Rect>,
  threshold: number,
  spacing: boolean,
): Snap {
  const targets = [...others];
  const x = snapAxis(moving, targets, threshold, "x", spacing);
  const y = snapAxis(moving, targets, threshold, "y", spacing);
  const placed = { ...moving, x: moving.x + x.offset, y: moving.y + y.offset };
  const gaps = spacing
    ? (["x", "y"] as const).flatMap((axis) =>
        evenGaps(
          span(placed, axis),
          targets.map((rect) => span(rect, axis)),
          axis,
        ),
      )
    : [];
  return { dx: x.offset, dy: y.offset, guides: { x: x.line, y: y.line, gaps } };
}

/**
 * Snaps the edges and the center of a moving box to the edges and centers of other boxes,
 * or to an equal space with its nearest neighbors, whichever is closer.
 */
export function snapRect(
  moving: Rect,
  others: Iterable<Rect>,
  threshold: number,
): Snap {
  return snapBox(moving, others, threshold, true);
}

/** Snaps a point, such as a dragged corner, to the edges and centers of other boxes. */
export function snapPoint(
  point: Point,
  others: Iterable<Rect>,
  threshold: number,
): { point: Point; guides: Guides } {
  const snap = snapBox({ ...point, w: 0, h: 0 }, others, threshold, false);
  return {
    point: { x: point.x + snap.dx, y: point.y + snap.dy },
    guides: snap.guides,
  };
}
