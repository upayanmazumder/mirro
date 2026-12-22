import {
  bounds,
  connectorPath,
  unionBounds,
  type BoardObject,
  type ObjectLookup,
  type Rect,
} from "@mirro/board-model";
import type { Theme } from "../draw";

/** Exports always use the light colors, so a file looks the same in any app theme. */
export const EXPORT_THEME: Theme = {
  ink: "#1f1b16",
  paper: "#ffffff",
  surface: "#ffffff",
  accent: "#c93a1e",
  line: "#e4ded2",
  dot: "#d9d2c4",
  guide: "#e5487d",
};

/** Room around the objects, in canvas units. It also holds strokes and arrowheads. */
const MARGIN = 24;

export interface ExportInput {
  /** The objects in draw order. */
  objects: readonly BoardObject[];
  resolve: ObjectLookup;
  area: Rect;
  theme: Theme;
}

/** Grows the area around its center to the width-to-height ratio, so a fitted picture does not stretch. */
export function fitToRatio(area: Rect, ratio: number): Rect {
  const w = Math.max(area.w, area.h * ratio);
  const h = w / ratio;
  return { x: area.x - (w - area.w) / 2, y: area.y - (h - area.h) / 2, w, h };
}

/** Returns the box that holds every object with a margin, or null for an empty board. */
export function exportArea(
  objects: readonly BoardObject[],
  resolve: ObjectLookup,
): Rect | null {
  const boxes = objects.flatMap((object) => {
    if (object.type !== "connector") return [bounds(object)];
    // An attached end follows its object, so the stored box can be stale.
    return connectorPath(object, resolve).map((point) => ({
      x: point.x,
      y: point.y,
      w: 0,
      h: 0,
    }));
  });
  const box = unionBounds(boxes);
  if (box === null) return null;
  return {
    x: box.x - MARGIN,
    y: box.y - MARGIN,
    w: box.w + MARGIN * 2,
    h: box.h + MARGIN * 2,
  };
}
