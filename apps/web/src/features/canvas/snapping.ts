import type { Point, Rect } from "@mirro/board-model";

/** The snap distance in screen pixels. Divide by the zoom for canvas units. */
export const SNAP_PIXELS = 8;

/** Canvas lines that a snap aligned to, for the overlay to draw. */
export interface Guides {
  x: number | null;
  y: number | null;
}

export interface Snap {
  dx: number;
  dy: number;
  guides: Guides;
}

export const NO_GUIDES: Guides = { x: null, y: null };

function xLines(rect: Rect): number[] {
  return [rect.x, rect.x + rect.w / 2, rect.x + rect.w];
}

function yLines(rect: Rect): number[] {
  return [rect.y, rect.y + rect.h / 2, rect.y + rect.h];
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

/** Snaps the edges and the center of a moving box to the edges and centers of other boxes. */
export function snapRect(
  moving: Rect,
  others: Iterable<Rect>,
  threshold: number,
): Snap {
  const targets = [...others];
  const x = nearest(xLines(moving), targets.flatMap(xLines), threshold);
  const y = nearest(yLines(moving), targets.flatMap(yLines), threshold);
  return {
    dx: x?.offset ?? 0,
    dy: y?.offset ?? 0,
    guides: { x: x?.line ?? null, y: y?.line ?? null },
  };
}

/** Snaps a point, such as a dragged corner, to the edges and centers of other boxes. */
export function snapPoint(
  point: Point,
  others: Iterable<Rect>,
  threshold: number,
): { point: Point; guides: Guides } {
  const snap = snapRect({ ...point, w: 0, h: 0 }, others, threshold);
  return {
    point: { x: point.x + snap.dx, y: point.y + snap.dy },
    guides: snap.guides,
  };
}
