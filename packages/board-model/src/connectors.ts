import type * as Y from "yjs";

import type { ObjectMap } from "./document";
import type { ObjectLookup } from "./geometry/connector";
import { connectorPath } from "./geometry/connector";
import { boxOf } from "./geometry/rect";
import { readObject } from "./read";

export function lookup(objects: Y.Map<ObjectMap>): ObjectLookup {
  return (id) => {
    const map = objects.get(id);
    return (map === undefined ? null : readObject(map)) ?? undefined;
  };
}

/** Sets a connector box to the box of its current path. Call it inside a transaction. */
export function writeConnectorPath(
  objects: Y.Map<ObjectMap>,
  map: ObjectMap,
): void {
  const connector = readObject(map);
  if (connector?.type !== "connector") return;
  const box = boxOf(connectorPath(connector, lookup(objects)));
  for (const key of ["x", "y", "w", "h"] as const) {
    if (map.get(key) !== box[key]) map.set(key, box[key]);
  }
}

/**
 * Updates the box of every connector attached to one of the moved objects.
 * Concurrent moves on two clients can leave a stale box until the next move,
 * so the renderer draws the path from the endpoints and uses the box only as an index hint.
 */
export function refreshConnectors(
  objects: Y.Map<ObjectMap>,
  moved: ReadonlySet<string>,
): void {
  for (const map of objects.values()) {
    const from = map.get("from") as { objectId?: unknown } | undefined;
    const to = map.get("to") as { objectId?: unknown } | undefined;
    const attached = [from?.objectId, to?.objectId].some(
      (id) => typeof id === "string" && moved.has(id),
    );
    if (map.get("type") === "connector" && attached)
      writeConnectorPath(objects, map);
  }
}
