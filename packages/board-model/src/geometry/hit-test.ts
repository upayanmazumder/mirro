import type { BoardObject, Point } from "../types";
import { compareZ } from "../z-order";
import type { ObjectLookup } from "./connector";
import { connectorPath } from "./connector";
import { center, rotatePoint } from "./rect";

export interface HitOptions {
  /** Extra distance in canvas units that still counts as a hit. */
  tolerance?: number;
  resolve?: ObjectLookup;
}

export function distanceToSegment(
  point: Point,
  start: Point,
  end: Point,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.min(
          1,
          Math.max(
            0,
            ((point.x - start.x) * dx + (point.y - start.y) * dy) /
              lengthSquared,
          ),
        );
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function insideEllipse(local: Point, rx: number, ry: number): boolean {
  if (rx <= 0 || ry <= 0) return local.x === 0 && local.y === 0;
  return (local.x / rx) ** 2 + (local.y / ry) ** 2 <= 1;
}

/** Tells whether a canvas point touches the object. */
export function hitTest(
  object: BoardObject,
  point: Point,
  options: HitOptions = {},
): boolean {
  const tolerance = Math.max(0, options.tolerance ?? 0);
  if (object.type === "connector") {
    const [start, end] = connectorPath(object, options.resolve);
    return distanceToSegment(point, start, end) <= tolerance;
  }
  const middle = center(object);
  const unrotated = rotatePoint(point, middle, -object.rotation);
  const local = { x: unrotated.x - middle.x, y: unrotated.y - middle.y };
  const rx = object.w / 2 + tolerance;
  const ry = object.h / 2 + tolerance;
  if (object.type === "ellipse") return insideEllipse(local, rx, ry);
  return Math.abs(local.x) <= rx && Math.abs(local.y) <= ry;
}

/** Returns the front-most object under the point, or null. */
export function topmostHit(
  objects: Iterable<BoardObject>,
  point: Point,
  options: HitOptions = {},
): BoardObject | null {
  let best: BoardObject | null = null;
  for (const object of objects) {
    if (
      (best === null || compareZ(object, best) > 0) &&
      hitTest(object, point, options)
    )
      best = object;
  }
  return best;
}
