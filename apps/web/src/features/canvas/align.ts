import {
  bounds,
  LOCAL_ORIGIN,
  unionBounds,
  type BoardObject,
  type Rect,
} from "@mirro/board-model";
import type * as Y from "yjs";
import { moveObjects, reparent } from "./commands";
import type { Scene } from "./scene";

export type AlignEdge =
  "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

type Shift = { dx: number; dy: number };

/** Connectors follow their ends, so only boxes line up. */
function boxes(scene: Scene, ids: readonly string[]): BoardObject[] {
  return ids.flatMap((id) => {
    const object = scene.get(id);
    return object === undefined || object.type === "connector" ? [] : [object];
  });
}

function shiftFor(box: Rect, target: Rect, edge: AlignEdge): Shift {
  switch (edge) {
    case "left":
      return { dx: target.x - box.x, dy: 0 };
    case "hcenter":
      return { dx: target.x + target.w / 2 - (box.x + box.w / 2), dy: 0 };
    case "right":
      return { dx: target.x + target.w - (box.x + box.w), dy: 0 };
    case "top":
      return { dx: 0, dy: target.y - box.y };
    case "vcenter":
      return { dx: 0, dy: target.y + target.h / 2 - (box.y + box.h / 2) };
    case "bottom":
      return { dx: 0, dy: target.y + target.h - (box.y + box.h) };
  }
}

/**
 * Moves each object by its shift. A moved frame takes its children along unless they have a shift of their own.
 * Then shapes join the frame under their new center, as after a drag.
 */
function applyShifts(
  doc: Y.Doc,
  scene: Scene,
  shifts: ReadonlyMap<string, Shift>,
): void {
  const children = scene.all().filter((object) => object.parent !== null);
  doc.transact(() => {
    for (const [id, { dx, dy }] of shifts) {
      const object = scene.get(id);
      if (object === undefined || (dx === 0 && dy === 0)) continue;
      const riders =
        object.type === "frame"
          ? children.filter(
              (child) => child.parent === id && !shifts.has(child.id),
            )
          : [];
      moveObjects(doc, [object, ...riders], dx, dy);
    }
  }, LOCAL_ORIGIN);
  reparent(doc, scene, shifts.keys(), new Set());
}

/**
 * Lines up the edges or middles of the objects with the box around all of them.
 * Locked objects stay put and still count toward the box.
 */
export function align(
  doc: Y.Doc,
  scene: Scene,
  ids: readonly string[],
  edge: AlignEdge,
): void {
  const objects = boxes(scene, ids);
  const target = unionBounds(objects.map(bounds));
  if (objects.length < 2 || target === null) return;
  const shifts = new Map(
    objects
      .filter((object) => !object.locked)
      .map((object) => [object.id, shiftFor(bounds(object), target, edge)]),
  );
  applyShifts(doc, scene, shifts);
}

/**
 * Spreads three or more objects so the gaps between their boxes are equal.
 * The first and last objects on the axis stay where they are.
 */
export function distribute(
  doc: Y.Doc,
  scene: Scene,
  ids: readonly string[],
  axis: "x" | "y",
): void {
  const size = axis === "x" ? "w" : "h";
  const placed = boxes(scene, ids)
    .map((object) => ({ object, box: bounds(object) }))
    .sort((a, b) => a.box[axis] - b.box[axis]);
  const first = placed[0];
  const last = placed.at(-1);
  if (placed.length < 3 || first === undefined || last === undefined) return;
  const span = last.box[axis] + last.box[size] - first.box[axis];
  const filled = placed.reduce((sum, { box }) => sum + box[size], 0);
  const gap = (span - filled) / (placed.length - 1);
  const shifts = new Map<string, Shift>();
  let cursor = first.box[axis] + first.box[size] + gap;
  for (const { object, box } of placed.slice(1, -1)) {
    const delta = cursor - box[axis];
    if (!object.locked)
      shifts.set(
        object.id,
        axis === "x" ? { dx: delta, dy: 0 } : { dx: 0, dy: delta },
      );
    cursor += box[size] + gap;
  }
  applyShifts(doc, scene, shifts);
}
