import * as Y from "yjs";

import type { ObjectMap } from "./document";
import { objectsMap } from "./document";
import { MAX_PATH_POINTS } from "./limits";
import type { BoardObject, Endpoint, Style } from "./types";
import { ANCHORS, OBJECT_TYPES, TEXT_ALIGNS } from "./types";

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function readText(value: unknown): string {
  if (value instanceof Y.Text) return value.toJSON();
  return stringOr(value, "");
}

function readStyle(value: unknown): Style {
  const source =
    value instanceof Y.Map
      ? (value.toJSON() as Record<string, unknown>)
      : value;
  if (typeof source !== "object" || source === null) return {};
  const raw = source as Record<string, unknown>;
  const style: Style = {};
  if (typeof raw.fill === "string") style.fill = raw.fill;
  if (typeof raw.stroke === "string") style.stroke = raw.stroke;
  if (
    typeof raw.strokeWidth === "number" &&
    Number.isFinite(raw.strokeWidth) &&
    raw.strokeWidth >= 1 &&
    raw.strokeWidth <= 24
  )
    style.strokeWidth = raw.strokeWidth;
  if (typeof raw.fontSize === "number" && Number.isFinite(raw.fontSize))
    style.fontSize = raw.fontSize;
  const align = TEXT_ALIGNS.find((candidate) => candidate === raw.align);
  if (align !== undefined) style.align = align;
  return style;
}

function readEndpoint(value: unknown, fallback: Endpoint): Endpoint {
  if (typeof value !== "object" || value === null) return fallback;
  const raw = value as Record<string, unknown>;
  return {
    objectId: typeof raw.objectId === "string" ? raw.objectId : null,
    anchor:
      ANCHORS.find((candidate) => candidate === raw.anchor) ?? fallback.anchor,
    x: numberOr(raw.x, fallback.x),
    y: numberOr(raw.y, fallback.y),
  };
}

/**
 * Reads one object map from the board document as plain data.
 * Returns null when the map has no id or an unknown type, so a renderer can skip it.
 * Missing optional fields get defaults.
 */
export function readObject(map: ObjectMap): BoardObject | null {
  const id = map.get("id");
  const type = OBJECT_TYPES.find((candidate) => candidate === map.get("type"));
  if (typeof id !== "string" || id === "" || type === undefined) return null;
  const x = numberOr(map.get("x"), 0);
  const y = numberOr(map.get("y"), 0);
  const w = Math.max(0, numberOr(map.get("w"), 0));
  const h = Math.max(0, numberOr(map.get("h"), 0));
  const parent = map.get("parent");
  const base = {
    id,
    x,
    y,
    w,
    h,
    rotation: numberOr(map.get("rotation"), 0),
    text: readText(map.get("text")),
    z: stringOr(map.get("z"), ""),
    parent: typeof parent === "string" ? parent : null,
    style: readStyle(map.get("style")),
    locked: map.get("locked") === true,
    createdBy: stringOr(map.get("createdBy"), ""),
    createdAt: numberOr(map.get("createdAt"), 0),
    updatedAt: numberOr(map.get("updatedAt"), 0),
  };
  if (type === "path") {
    const value = map.get("points");
    const points: unknown = value instanceof Y.Array ? value.toArray() : value;
    if (
      !Array.isArray(points) ||
      points.length < 4 ||
      points.length > MAX_PATH_POINTS ||
      points.length % 2 !== 0 ||
      !points.every(
        (point: unknown) => typeof point === "number" && Number.isFinite(point),
      )
    )
      return null;
    return { ...base, type, points: points as number[] };
  }
  if (type !== "connector") return { ...base, type };
  return {
    ...base,
    type,
    from: readEndpoint(map.get("from"), {
      objectId: null,
      anchor: "center",
      x,
      y,
    }),
    to: readEndpoint(map.get("to"), {
      objectId: null,
      anchor: "center",
      x: x + w,
      y: y + h,
    }),
  };
}

/** Reads every valid object in the document. The order is not defined. Use compareZ to sort. */
export function readObjects(doc: Y.Doc): BoardObject[] {
  const objects: BoardObject[] = [];
  for (const map of objectsMap(doc).values()) {
    const object = readObject(map);
    if (object !== null) objects.push(object);
  }
  return objects;
}
