import * as Y from "yjs";

import type { ObjectMap } from "./document";
import { LOCAL_ORIGIN, objectsMap } from "./document";
import { lookup, refreshConnectors, writeConnectorPath } from "./connectors";
import { endpointPoint } from "./geometry/connector";
import { newObjectId } from "./ids";
import {
  BoardFullError,
  MAX_OBJECTS,
  coordinate,
  finite,
  limitText,
  sanitizeEndpoint,
  sanitizePoints,
  sanitizeStyle,
  size,
} from "./limits";
import { readObject } from "./read";
import { setText } from "./text";
import type { Endpoint, ObjectInput, ObjectPatch, Style } from "./types";
import { OBJECT_TYPES } from "./types";
import { keyAbove } from "./z-order";

export interface EditOptions {
  /** Defaults to LOCAL_ORIGIN, the only origin that the per-user undo stack tracks. */
  origin?: unknown;
  /** Epoch milliseconds for updatedAt. Defaults to Date.now(). */
  now?: number;
}

export interface CreateOptions extends EditOptions {
  createdBy: string;
  /** Defaults to a new ULID. */
  id?: string;
}

function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Writes a field only when it changes, so a no-op edit adds no update and no undo step. */
function setField(map: ObjectMap, key: string, value: unknown): boolean {
  if (sameValue(map.get(key), value)) return false;
  map.set(key, value);
  return true;
}

function writeStyle(map: ObjectMap, style: Style): boolean {
  const current = map.get("style");
  const target =
    current instanceof Y.Map
      ? (current as Y.Map<unknown>)
      : new Y.Map<unknown>();
  if (target !== current) map.set("style", target);
  let changed = target !== current;
  for (const [key, value] of Object.entries(sanitizeStyle(style))) {
    if (!sameValue(target.get(key), value)) {
      target.set(key, value);
      changed = true;
    }
  }
  return changed;
}

function writeText(map: ObjectMap, text: string): boolean {
  const next = limitText(text);
  const current = map.get("text");
  if (current instanceof Y.Text) {
    if (current.toJSON() === next) return false;
    setText(current, next);
    return true;
  }
  map.set("text", new Y.Text(next));
  return true;
}

function writeParent(
  map: ObjectMap,
  id: string,
  parent: string | null,
): boolean {
  if (parent === id)
    throw new RangeError("An object cannot be its own parent.");
  return setField(map, "parent", parent);
}

function writeGeometry(map: ObjectMap, patch: ObjectPatch): boolean {
  let changed = false;
  if (patch.x !== undefined)
    changed = setField(map, "x", coordinate(patch.x, "x")) || changed;
  if (patch.y !== undefined)
    changed = setField(map, "y", coordinate(patch.y, "y")) || changed;
  if (patch.w !== undefined)
    changed = setField(map, "w", size(patch.w, "w")) || changed;
  if (patch.h !== undefined)
    changed = setField(map, "h", size(patch.h, "h")) || changed;
  if (patch.rotation !== undefined) {
    changed =
      setField(map, "rotation", finite(patch.rotation, "rotation")) || changed;
  }
  return changed;
}

function defaultEndpoints(input: ObjectInput): {
  from: Endpoint;
  to: Endpoint;
} {
  return {
    from: input.from ?? {
      objectId: null,
      anchor: "center",
      x: input.x,
      y: input.y,
    },
    to: input.to ?? {
      objectId: null,
      anchor: "center",
      x: input.x + input.w,
      y: input.y + input.h,
    },
  };
}

/**
 * Adds an object to the board in one transaction and returns its id.
 * A new object goes on top of the z order unless the input sets z.
 * A connector box comes from its path, so the input box only seeds missing endpoints.
 */
export function createObject(
  doc: Y.Doc,
  input: ObjectInput,
  options: CreateOptions,
): string {
  if (!OBJECT_TYPES.includes(input.type))
    throw new RangeError("type is not supported.");
  if (input.type !== "path" && input.points !== undefined)
    throw new RangeError("Only paths have points.");
  const points =
    input.type === "path" ? sanitizePoints(input.points ?? []) : undefined;
  const objects = objectsMap(doc);
  if (objects.size >= MAX_OBJECTS) throw new BoardFullError();
  const now = options.now ?? Date.now();
  const id = options.id ?? newObjectId(now);
  if (objects.has(id)) throw new RangeError(`Object ${id} already exists.`);
  doc.transact(() => {
    const map = new Y.Map<unknown>();
    objects.set(id, map);
    map.set("id", id);
    map.set("type", input.type);
    map.set("z", input.z ?? keyAbove(zKeys(objects, id)));
    map.set("createdBy", options.createdBy);
    map.set("createdAt", now);
    map.set("updatedAt", now);
    map.set("rotation", 0);
    map.set("parent", null);
    map.set("locked", input.locked ?? false);
    if (points !== undefined) map.set("points", Y.Array.from(points));
    writeGeometry(map, input);
    writeText(map, input.text ?? "");
    writeStyle(map, input.style ?? {});
    if (input.parent !== undefined) writeParent(map, id, input.parent);
    if (input.type === "connector") {
      const { from, to } = defaultEndpoints(input);
      map.set("from", sanitizeEndpoint(from, "from"));
      map.set("to", sanitizeEndpoint(to, "to"));
      writeConnectorPath(objects, map);
    }
  }, options.origin ?? LOCAL_ORIGIN);
  return id;
}

function* zKeys(objects: Y.Map<ObjectMap>, except: string): Generator<string> {
  for (const [id, map] of objects) {
    const z = map.get("z");
    if (id !== except && typeof z === "string") yield z;
  }
}

/**
 * Changes the given fields of one object in one transaction.
 * Returns false when the object does not exist.
 * Connectors keep a box that follows their path, so a patch to a connector box is ignored.
 * Connectors attached to a moved shape get a new box in the same transaction.
 */
export function updateObject(
  doc: Y.Doc,
  id: string,
  patch: ObjectPatch,
  options: EditOptions = {},
): boolean {
  const objects = objectsMap(doc);
  const map = objects.get(id);
  const object = map === undefined ? null : readObject(map);
  if (map === undefined || object === null) return false;
  if (object.locked && patch.locked !== false) return false;
  if (patch.points !== undefined && object.type !== "path")
    throw new RangeError("Only paths have points.");
  const points =
    patch.points === undefined ? undefined : sanitizePoints(patch.points);
  doc.transact(() => {
    let changed = false;
    let moved = false;
    if (patch.locked !== undefined)
      changed = setField(map, "locked", patch.locked) || changed;
    if (points !== undefined) {
      const current = map.get("points");
      if (
        !(current instanceof Y.Array) ||
        !sameValue(current.toArray(), points)
      ) {
        map.set("points", Y.Array.from(points));
        changed = true;
      }
    }
    if (object.type === "connector") {
      if (patch.from !== undefined)
        changed =
          setField(map, "from", sanitizeEndpoint(patch.from, "from")) ||
          changed;
      if (patch.to !== undefined)
        changed =
          setField(map, "to", sanitizeEndpoint(patch.to, "to")) || changed;
      if (changed) writeConnectorPath(objects, map);
    } else {
      moved = writeGeometry(map, patch);
      changed = moved || changed;
    }
    if (patch.text !== undefined)
      changed = writeText(map, patch.text) || changed;
    if (patch.z !== undefined) changed = setField(map, "z", patch.z) || changed;
    if (patch.parent !== undefined)
      changed = writeParent(map, id, patch.parent) || changed;
    if (patch.style !== undefined)
      changed = writeStyle(map, patch.style) || changed;
    if (changed) map.set("updatedAt", options.now ?? Date.now());
    if (moved) refreshConnectors(objects, new Set([id]));
  }, options.origin ?? LOCAL_ORIGIN);
  return true;
}

/**
 * Deletes objects in one transaction and returns the ids that existed.
 * Children of a deleted frame stay on the board without a parent.
 * A connector end attached to a deleted object becomes a free end at the same point.
 */
export function deleteObjects(
  doc: Y.Doc,
  ids: Iterable<string>,
  options: EditOptions = {},
): string[] {
  const objects = objectsMap(doc);
  const removed = new Set(
    [...ids].filter((id) => {
      const map = objects.get(id);
      return map !== undefined && map.get("locked") !== true;
    }),
  );
  if (removed.size === 0) return [];
  const resolve = lookup(objects);
  doc.transact(() => {
    const detached: [ObjectMap, "from" | "to", Endpoint][] = [];
    for (const map of objects.values()) {
      const object = readObject(map);
      if (object === null || removed.has(object.id)) continue;
      if (object.parent !== null && removed.has(object.parent))
        map.set("parent", null);
      if (object.type !== "connector") continue;
      for (const key of ["from", "to"] as const) {
        const endpoint = object[key];
        if (endpoint.objectId === null || !removed.has(endpoint.objectId))
          continue;
        const point = endpointPoint(endpoint, resolve);
        detached.push([
          map,
          key,
          { objectId: null, anchor: endpoint.anchor, x: point.x, y: point.y },
        ]);
      }
    }
    for (const id of removed) objects.delete(id);
    for (const [map, key, endpoint] of detached) map.set(key, endpoint);
  }, options.origin ?? LOCAL_ORIGIN);
  return [...removed];
}
