import {
  bounds,
  unionBounds,
  type BoardObject,
  type ObjectType,
  type Rect,
  type ShapeObject,
} from "@mirro/board-model";
import type { Camera } from "./camera";
import { fillOf, STROKE_WIDTH, textLayout } from "./draw";

/** Which kinds of object each selection control changes. */
const KINDS = {
  fill: { sticky: true, rect: true, ellipse: true },
  text: { sticky: true, rect: true, ellipse: true, text: true, frame: true },
  line: { rect: true, ellipse: true, path: true, connector: true },
} satisfies Record<string, Partial<Record<ObjectType, true>>>;

export type StyleKind = keyof typeof KINDS;

/** The unlocked objects that a control of this kind changes. */
export function editable(
  objects: readonly BoardObject[],
  kind: StyleKind,
): BoardObject[] {
  const kinds: Partial<Record<ObjectType, true>> = KINDS[kind];
  return objects.filter((object) => !object.locked && kinds[object.type]);
}

/** The value that every item shares, or null when they differ or there are none. */
function shared<T>(values: readonly T[]): T | null {
  const [first] = values;
  return first !== undefined && values.every((value) => value === first)
    ? first
    : null;
}

/** The current look of the selection, for the controls to show as chosen. */
export function sharedStyle(objects: readonly BoardObject[]) {
  const shapes = (kind: StyleKind) =>
    editable(objects, kind).filter(
      (object): object is ShapeObject =>
        object.type !== "connector" && object.type !== "path",
    );
  return {
    fill: shared(
      shapes("fill").map((object) => fillOf(object)?.toUpperCase() ?? null),
    ),
    fontSize: shared(shapes("text").map((object) => textLayout(object).size)),
    align: shared(shapes("text").map((object) => textLayout(object).align)),
    strokeWidth: shared(
      editable(objects, "line").map(
        (object) =>
          object.style.strokeWidth ??
          (object.type === "path" ? 3 : STROKE_WIDTH),
      ),
    ),
  };
}

/** The box around the objects on screen, in pixels from the top left of the canvas. */
export function screenBox(
  objects: readonly BoardObject[],
  camera: Camera,
): Rect | null {
  const box = unionBounds(objects.map(bounds));
  if (box === null) return null;
  return {
    x: (box.x - camera.x) * camera.zoom,
    y: (box.y - camera.y) * camera.zoom,
    w: box.w * camera.zoom,
    h: box.h * camera.zoom,
  };
}
