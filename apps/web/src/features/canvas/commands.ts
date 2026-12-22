import {
  bounds,
  center,
  compareZ,
  createObject,
  deleteObjects,
  generateNKeysBetween,
  LOCAL_ORIGIN,
  newObjectId,
  updateObject,
  type BoardObject,
  type Endpoint,
  type Style,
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

/** Moves the selection one z step. Locked objects stay where they are. */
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

/** Attaches a copied end to the copy of its target. An end whose target left the board becomes free. */
function shiftEnd(
  end: Endpoint,
  ids: ReadonlyMap<string, string>,
  scene: Scene,
  offset: number,
): Endpoint {
  if (end.objectId !== null && ids.has(end.objectId))
    return { ...end, objectId: ids.get(end.objectId) ?? null };
  if (end.objectId !== null && scene.get(end.objectId) !== undefined)
    return end;
  return { ...end, objectId: null, x: end.x + offset, y: end.y + offset };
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
  return insertCopies(
    doc,
    scene,
    ids.flatMap((id) => scene.get(id) ?? []),
    DUPLICATE_OFFSET,
    userId,
  );
}

/**
 * Adds copies of the objects moved by the offset on both axes and returns the new ids.
 * The objects may come from another board, so a parent that is not on this board is dropped.
 */
export function insertCopies(
  doc: Y.Doc,
  scene: Scene,
  objects: readonly BoardObject[],
  offset: number,
  userId: string,
): string[] {
  const originals = [...objects].sort(drawOrder);
  const copies = new Map(originals.map((object) => [object.id, newObjectId()]));
  const parentOf = (parent: string | null) =>
    parent === null
      ? null
      : (copies.get(parent) ??
        (scene.get(parent) === undefined ? null : parent));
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
        x: object.x + offset,
        y: object.y + offset,
        w: object.w,
        h: object.h,
        text: object.text,
        rotation: object.rotation,
        style: object.style,
        locked: object.locked,
        ...(object.type === "path" ? { points: object.points } : {}),
        z: keys[originals.indexOf(object)] ?? object.z,
        parent: parentOf(object.parent),
        ...(object.type === "connector"
          ? {
              from: shiftEnd(object.from, copies, scene, offset),
              to: shiftEnd(object.to, copies, scene, offset),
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

/** Sets the given style fields on each object in one transaction. Locked objects keep their style. */
export function setStyle(
  doc: Y.Doc,
  ids: readonly string[],
  patch: Partial<Style>,
): void {
  doc.transact(() => {
    for (const id of ids) updateObject(doc, id, { style: patch });
  }, LOCAL_ORIGIN);
}

export function setLocked(
  doc: Y.Doc,
  ids: readonly string[],
  locked: boolean,
): void {
  doc.transact(() => {
    for (const id of ids) updateObject(doc, id, { locked });
  }, LOCAL_ORIGIN);
}

function restackTo(
  doc: Y.Doc,
  scene: Scene,
  ids: readonly string[],
  end: "front" | "back",
): void {
  const chosen = new Set(ids);
  const objects = scene.all();
  const moving = objects
    .filter((object) => chosen.has(object.id) && !object.locked)
    .sort(compareZ);
  if (moving.length === 0) return;
  const rest = objects.filter((object) => !chosen.has(object.id));
  const keys =
    end === "front"
      ? keysOnTop(rest, moving.length)
      : generateNKeysBetween(
          null,
          rest.map((object) => object.z).sort()[0] ?? null,
          moving.length,
        );
  doc.transact(() => {
    moving.forEach((object, index) => {
      const z = keys[index];
      if (z !== undefined) updateObject(doc, object.id, { z });
    });
  }, LOCAL_ORIGIN);
}

/** Puts the objects above every other object. They keep their order between themselves. */
export function toFront(
  doc: Y.Doc,
  scene: Scene,
  ids: readonly string[],
): void {
  restackTo(doc, scene, ids, "front");
}

export function toBack(doc: Y.Doc, scene: Scene, ids: readonly string[]): void {
  restackTo(doc, scene, ids, "back");
}

/** Deletes the objects that are not locked. Returns the ids of the locked objects, which stay. */
export function deleteUnlocked(
  doc: Y.Doc,
  scene: Scene,
  ids: readonly string[],
): string[] {
  deleteObjects(doc, ids);
  return ids.filter((id) => scene.get(id)?.locked === true);
}

/** What the canvas says after a delete skipped locked objects. */
export function lockedMessage(count: number): string {
  return count === 1
    ? "1 locked object was not deleted."
    : `${count} locked objects were not deleted.`;
}
