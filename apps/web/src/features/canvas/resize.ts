import type { Point, Rect } from "@mirro/board-model";

export const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
export type Handle = (typeof HANDLES)[number];

const MIN_SIZE = 1;

export function handlePoint(rect: Rect, handle: Handle): Point {
  const x = handle.includes("w")
    ? rect.x
    : handle.includes("e")
      ? rect.x + rect.w
      : rect.x + rect.w / 2;
  const y = handle.includes("n")
    ? rect.y
    : handle.includes("s")
      ? rect.y + rect.h
      : rect.y + rect.h / 2;
  return { x, y };
}

/** Returns the handle within the tolerance of the point, or null. */
export function handleAt(
  rect: Rect,
  point: Point,
  tolerance: number,
): Handle | null {
  for (const handle of HANDLES) {
    const at = handlePoint(rect, handle);
    if (
      Math.abs(at.x - point.x) <= tolerance &&
      Math.abs(at.y - point.y) <= tolerance
    )
      return handle;
  }
  return null;
}

function normalize(x0: number, y0: number, x1: number, y1: number): Rect {
  const x = Math.min(x0, x1);
  const y = Math.min(y0, y1);
  return {
    x,
    y,
    w: Math.max(MIN_SIZE, Math.abs(x1 - x0)),
    h: Math.max(MIN_SIZE, Math.abs(y1 - y0)),
  };
}

/**
 * Drags one handle of the start box to the point. The opposite side stays in place.
 * With keepAspect, a corner scales both sides and an edge also resizes the other axis around the center.
 */
export function resizeRect(
  start: Rect,
  handle: Handle,
  point: Point,
  keepAspect: boolean,
): Rect {
  const left = handle.includes("w");
  const right = handle.includes("e");
  const top = handle.includes("n");
  const bottom = handle.includes("s");
  let x0 = left ? point.x : start.x;
  let x1 = right ? point.x : start.x + start.w;
  let y0 = top ? point.y : start.y;
  let y1 = bottom ? point.y : start.y + start.h;
  if (!keepAspect || start.w <= 0 || start.h <= 0)
    return normalize(x0, y0, x1, y1);
  const horizontal = left || right;
  const vertical = top || bottom;
  if (horizontal && vertical) {
    const scale = Math.max(
      Math.abs(x1 - x0) / start.w,
      Math.abs(y1 - y0) / start.h,
    );
    const w = Math.sign(x1 - x0 || 1) * start.w * scale;
    const h = Math.sign(y1 - y0 || 1) * start.h * scale;
    if (left) x0 = x1 - w;
    else x1 = x0 + w;
    if (top) y0 = y1 - h;
    else y1 = y0 + h;
  } else if (horizontal) {
    const h = (Math.abs(x1 - x0) * start.h) / start.w;
    y0 = start.y + start.h / 2 - h / 2;
    y1 = y0 + h;
  } else {
    const w = (Math.abs(y1 - y0) * start.w) / start.h;
    x0 = start.x + start.w / 2 - w / 2;
    x1 = x0 + w;
  }
  return normalize(x0, y0, x1, y1);
}

/** Returns the box between two drag points, for new shapes and the marquee. */
export function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}

/** Tells whether the inner box lies fully inside the outer box. */
export function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}
