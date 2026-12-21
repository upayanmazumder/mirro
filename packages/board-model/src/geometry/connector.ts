import type {
  Anchor,
  BoardObject,
  ConnectorObject,
  Endpoint,
  Point,
} from "../types";
import type { Placed } from "./rect";
import { center, rotatePoint } from "./rect";

export type ObjectLookup = (id: string) => BoardObject | undefined;

/** Returns the point of an anchor on the object outline, with the object rotation applied. */
export function anchorPoint(object: Placed, anchor: Anchor): Point {
  const middle = center(object);
  const local: Record<Anchor, Point> = {
    top: { x: middle.x, y: object.y },
    right: { x: object.x + object.w, y: middle.y },
    bottom: { x: middle.x, y: object.y + object.h },
    left: { x: object.x, y: middle.y },
    center: middle,
  };
  return rotatePoint(local[anchor], middle, object.rotation ?? 0);
}

/**
 * Resolves an endpoint to a canvas point. An attached endpoint follows its object.
 * The stored x and y apply when the endpoint is free, or when its object is missing.
 */
export function endpointPoint(
  endpoint: Endpoint,
  resolve?: ObjectLookup,
): Point {
  if (endpoint.objectId !== null && resolve !== undefined) {
    const target = resolve(endpoint.objectId);
    if (target !== undefined && target.type !== "connector")
      return anchorPoint(target, endpoint.anchor);
  }
  return { x: endpoint.x, y: endpoint.y };
}

/** Returns the connector path as a straight segment from its start to its end. */
export function connectorPath(
  connector: Pick<ConnectorObject, "from" | "to">,
  resolve?: ObjectLookup,
): [Point, Point] {
  return [
    endpointPoint(connector.from, resolve),
    endpointPoint(connector.to, resolve),
  ];
}
