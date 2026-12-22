import { MAX_PATH_POINTS, createObject, type Point } from "@mirro/board-model";
import type { Gesture, Pointer, ToolContext } from "./gesture";

/** A new point is kept only after the pointer moved this far, in screen pixels. */
const POINT_SPACING_PIXELS = 4;

/** How far a simplified stroke may stray from the drawn one, in screen pixels. */
const SIMPLIFY_PIXELS = 1.5;

/** A stroke keeps at most this many points. The document allows twice as many numbers. */
export const MAX_STROKE_POINTS = 2000;

/** The default line width of a new drawing, in canvas units. */
const DEFAULT_STROKE_WIDTH = 3;

function offLine(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  return Math.abs(dy * (point.x - start.x) - dx * (point.y - start.y)) / length;
}

/** Ramer–Douglas–Peucker. Keeps both ends and drops points within epsilon of the line between kept ones. */
export function simplify(points: readonly Point[], epsilon: number): Point[] {
  if (points.length < 3) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  // An explicit stack keeps a 10,000-point scribble from overflowing the call stack.
  const stack: [number, number][] = [[0, points.length - 1]];
  for (let range = stack.pop(); range !== undefined; range = stack.pop()) {
    const [first, last] = range;
    const start = points[first];
    const end = points[last];
    if (start === undefined || end === undefined) continue;
    let far = -1;
    let farDistance = epsilon;
    for (let i = first + 1; i < last; i++) {
      const point = points[i];
      if (point === undefined) continue;
      const distance = offLine(point, start, end);
      if (distance > farDistance) {
        far = i;
        farDistance = distance;
      }
    }
    if (far === -1) continue;
    keep[far] = 1;
    stack.push([first, far], [far, last]);
  }
  return points.filter((_, index) => keep[index] === 1);
}

/** Thins a stroke to at most max points by taking evenly spaced ones. Keeps both ends. */
export function capPoints(points: readonly Point[], max: number): Point[] {
  if (points.length <= max) return [...points];
  const step = (points.length - 1) / (max - 1);
  const thinned: Point[] = [];
  for (let i = 0; i < max; i++) {
    const point = points[Math.round(i * step)];
    if (point !== undefined) thinned.push(point);
  }
  return thinned;
}

/** Turns raw pointer points into the points of a stored path, or null when there is no stroke. */
export function strokePoints(raw: readonly Point[], zoom: number): Point[] {
  const first = raw[0];
  if (first === undefined) return [];
  // A tap becomes a dot: two equal points give the round cap something to draw.
  const stroke =
    raw.length === 1
      ? [first, { ...first }]
      : simplify(raw, SIMPLIFY_PIXELS / zoom);
  return capPoints(stroke, Math.min(MAX_STROKE_POINTS, MAX_PATH_POINTS / 2));
}

/** The P tool: draw freehand. The stroke becomes one path object on release. */
export function startPen(ctx: ToolContext, pointer: Pointer): Gesture {
  const raw: Point[] = [pointer.point];
  ctx.overlay.preview = { kind: "path", points: raw };
  return {
    move: (current) => {
      const last = raw.at(-1);
      if (
        last === undefined ||
        Math.hypot(current.point.x - last.x, current.point.y - last.y) *
          ctx.zoom >=
          POINT_SPACING_PIXELS
      )
        raw.push(current.point);
    },
    end: (current) => {
      const last = raw.at(-1);
      if (
        last !== undefined &&
        (last.x !== current.point.x || last.y !== current.point.y)
      )
        raw.push(current.point);
      ctx.overlay.preview = null;
      const points = strokePoints(raw, ctx.zoom);
      if (points.length === 0) return;
      const xs = points.map((point) => point.x);
      const ys = points.map((point) => point.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      createObject(
        ctx.doc,
        {
          type: "path",
          x,
          y,
          w: Math.max(...xs) - x,
          h: Math.max(...ys) - y,
          points: points.flatMap((point) => [point.x - x, point.y - y]),
          style: { strokeWidth: DEFAULT_STROKE_WIDTH },
        },
        { createdBy: ctx.userId },
      );
    },
    cancel: () => {
      ctx.overlay.preview = null;
    },
  };
}
