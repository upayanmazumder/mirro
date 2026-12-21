import {
  bounds,
  center,
  createObject,
  LOCAL_ORIGIN,
  newObjectId,
  updateObject,
  type BoardObject,
  type Endpoint,
} from "@mirro/board-model";
import type * as Y from "yjs";
import { contains } from "./resize";
import type { Scene } from "./scene";
import { drawOrder } from "./scene";
import { keysOnTop, lower, raise } from "./stacking";

/** Copies land this far below and to the right of the originals, in canvas units. */
export const DUPLICATE_OFFSET = 16;

/** The selected objects plus the children of selected frames. */
export function movingSet(
  scene: Scene,
  ids: readonly string[],
): Map<string, BoardObject> {
  const moving = new Map(
    ids.flatMap((id) => {
      const object = scene.get(id);
      return object === undefined ? [] : [[id, object] as const];
    }),
  );
  for (const object of scene.all())
    if (object.parent !== null && moving.get(object.parent)?.type === "frame")
      moving.set(object.id, object);
  return moving;
}

function moveEnd(end: Endpoint, dx: number, dy: number): Endpoint {
  return end.objectId === null ? { ...end, x: end.x + dx, y: end.y + dy } : end;
}

/** Moves the objects from their given positions by (dx, dy) in one transaction. */
export function moveObjects(
  doc: Y.Doc,
  objects: Iterable<BoardObject>,
  dx: number,
  dy: number,
): void {
  doc.transact(() => {
    for (const object of objects) {
      if (object.type === "connector")
        updateObject(doc, object.id, {
          from: moveEnd(object.from, dx, dy),
          to: moveEnd(object.to, dx, dy),
        });
      else
        updateObject(doc, object.id, {
          x: object.x + dx,
          y: object.y + dy,
        });
    }
  }, LOCAL_ORIGIN);
}

/** Moves the selection by a keyboard step, then updates frame membership as a drag does. */
export function nudge(
  doc: Y.Doc,
  scene: Scene,
  ids: readonly string[],
  dx: number,
  dy: number,
): void {
  const moving = movingSet(scene, ids);
  if (moving.size === 0) return;
  moveObjects(doc, moving.values(), dx, dy);
  reparent(doc, scene, ids, new Set(moving.keys()));
}

export function restack(
  doc: Y.Doc,
  scene: Scene,
  ids: readonly string[],
  step: "up" | "down",
): void {
  const changes = (step === "up" ? raise : lower)(scene.all(), new Set(ids));
  if (changes.size === 0) return;
  doc.transact(() => {
    for (const [id, z] of changes) updateObject(doc, id, { z });
  }, LOCAL_ORIGIN);
}

/** Returns the front-most frame that holds the point, other than the excluded objects. */
function frameAt(
  scene: Scene,
  box: BoardObject,
  exclude: ReadonlySet<string>,
): string | null {
  const middle = center(bounds(box));
  const frames = scene
    .inRect({ ...middle, w: 0, h: 0 })
    .filter(
      (object) =>
        object.type === "frame" &&
        !exclude.has(object.id) &&
        contains(object, { ...middle, w: 0, h: 0 }),
    );
  return frames.at(-1)?.id ?? null;
}

/** Sets the parent of each dropped shape to the frame under its center, or clears it. */
export function reparent(
  doc: Y.Doc,
  scene: Scene,
  ids: Iterable<string>,
  exclude: ReadonlySet<string>,
): void {
  doc.transact(() => {
    for (const id of ids) {
      const object = scene.get(id);
      if (
        object === undefined ||
        object.type === "connector" ||
        object.type === "frame"
      )
        continue;
      const parent = frameAt(scene, object, exclude);
      if (parent !== object.parent) updateObject(doc, id, { parent });
    }
  }, LOCAL_ORIGIN);
}

/** Puts the shapes that lie fully inside a new frame into it. */
export function adoptInto(doc: Y.Doc, scene: Scene, frameId: string): void {
  const frame = scene.get(frameId);
  if (frame === undefined) return;
  doc.transact(() => {
    for (const object of scene.inRect(frame)) {
      if (
        object.type === "connector" ||
        object.type === "frame" ||
        object.parent !== null
      )
        continue;
      if (contains(frame, bounds(object)))
        updateObject(doc, object.id, { parent: frameId });
    }
  }, LOCAL_ORIGIN);
}

function shiftEnd(end: Endpoint, ids: ReadonlyMap<string, string>): Endpoint {
  if (end.objectId !== null && ids.has(end.objectId))
    return { ...end, objectId: ids.get(end.objectId) ?? null };
  if (end.objectId !== null) return end;
  return { ...end, x: end.x + DUPLICATE_OFFSET, y: end.y + DUPLICATE_OFFSET };
}

/**
 * Copies the objects on top of the z order and returns the new ids.
 * Copies of connectors and children attach to the copies of their targets and frames.
 */
export function duplicate(
  doc: Y.Doc,
  scene: Scene,
  ids: readonly string[],
  userId: string,
): string[] {
  const originals = ids.flatMap((id) => scene.get(id) ?? []).sort(drawOrder);
  const copies = new Map(originals.map((object) => [object.id, newObjectId()]));
  const keys = keysOnTop(scene.all(), originals.length);
  // Shapes go first, so a copied connector can find the copy it attaches to.
  const ordered = [
    ...originals.filter((object) => object.type !== "connector"),
    ...originals.filter((object) => object.type === "connector"),
  ];
  doc.transact(() => {
    for (const object of ordered) {
      const input = {
        type: object.type,
        x: object.x + DUPLICATE_OFFSET,
        y: object.y + DUPLICATE_OFFSET,
        w: object.w,
        h: object.h,
        text: object.text,
        rotation: object.rotation,
        style: object.style,
        locked: object.locked,
        ...(object.type === "path" ? { points: object.points } : {}),
        z: keys[originals.indexOf(object)] ?? object.z,
        parent:
          object.parent === null
            ? null
            : (copies.get(object.parent) ?? object.parent),
        ...(object.type === "connector"
          ? {
              from: shiftEnd(object.from, copies),
              to: shiftEnd(object.to, copies),
            }
          : {}),
      };
      createObject(doc, input, {
        createdBy: userId,
        id: copies.get(object.id) ?? newObjectId(),
      });
    }
  }, LOCAL_ORIGIN);
  return [...copies.values()];
}
