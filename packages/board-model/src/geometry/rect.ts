import type { BoardObject, Point, Rect } from "../types";

/** A rectangle with a rotation in degrees, clockwise on screen, around its center. */
export interface Placed extends Rect {
  rotation?: number;
}

export function center(rect: Rect): Point {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

export function rotatePoint(
  point: Point,
  origin: Point,
  degrees: number,
): Point {
  if (degrees % 360 === 0) return { x: point.x, y: point.y };
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
  };
}

function corners(rect: Placed): Point[] {
  const origin = center(rect);
  const rotation = rect.rotation ?? 0;
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.w, y: rect.y },
    { x: rect.x + rect.w, y: rect.y + rect.h },
    { x: rect.x, y: rect.y + rect.h },
  ].map((corner) => rotatePoint(corner, origin, rotation));
}

export function boxOf(points: readonly Point[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Returns the axis-aligned box that holds the object on the canvas.
 * A connector stores its path box, so it is returned as stored.
 */
export function bounds(object: Placed | BoardObject): Rect {
  if ("type" in object && object.type === "connector") {
    return { x: object.x, y: object.y, w: object.w, h: object.h };
  }
  return boxOf(corners(object));
}

/** Returns the box that holds every given box, or null for an empty list. */
export function unionBounds(rects: Iterable<Rect>): Rect | null {
  const points: Point[] = [];
  for (const rect of rects) {
    points.push(
      { x: rect.x, y: rect.y },
      { x: rect.x + rect.w, y: rect.y + rect.h },
    );
  }
  return points.length === 0 ? null : boxOf(points);
}
