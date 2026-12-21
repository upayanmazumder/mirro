import {
  ANCHORS,
  anchorPoint,
  type BoardObject,
  type Endpoint,
  type Point,
} from "@mirro/board-model";
import type { Scene } from "./scene";

function nearestAnchor(
  object: BoardObject,
  point: Point,
): { endpoint: Endpoint; distance: number } {
  let best: { endpoint: Endpoint; distance: number } | null = null;
  for (const anchor of ANCHORS) {
    const at = anchorPoint(object, anchor);
    const distance = Math.hypot(at.x - point.x, at.y - point.y);
    if (best === null || distance < best.distance)
      best = { endpoint: { objectId: object.id, anchor, ...at }, distance };
  }
  return (
    best ?? {
      endpoint: { objectId: object.id, anchor: "center", ...point },
      distance: 0,
    }
  );
}

/**
 * Picks the connector end for a point. An anchor within the radius wins.
 * Inside a shape the end takes the nearest anchor of that shape. Elsewhere the end stays free.
 */
export function endpointAt(
  scene: Scene,
  point: Point,
  radius: number,
  exclude?: string,
): Endpoint {
  const shapes = (objects: BoardObject[]) =>
    objects.filter(
      (object) => object.type !== "connector" && object.id !== exclude,
    );
  let best: { endpoint: Endpoint; distance: number } | null = null;
  const near = scene.inRect({
    x: point.x - radius,
    y: point.y - radius,
    w: radius * 2,
    h: radius * 2,
  });
  for (const object of shapes(near)) {
    const candidate = nearestAnchor(object, point);
    if (
      candidate.distance <= radius &&
      (best === null || candidate.distance < best.distance)
    )
      best = candidate;
  }
  if (best !== null) return best.endpoint;
  const hit = scene.hitAt(point, 0);
  if (hit !== null && shapes([hit]).length > 0)
    return nearestAnchor(hit, point).endpoint;
  return { objectId: null, anchor: "center", x: point.x, y: point.y };
}
