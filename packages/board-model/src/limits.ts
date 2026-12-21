import type { Endpoint, Style } from "./types";
import { ANCHORS, TEXT_ALIGNS } from "./types";

// These limits mirror the BoardObject schema in api/public, so local edits never produce
// an object that the API or sync service rejects.
export const MAX_COORDINATE = 10_000_000;
export const MAX_TEXT_LENGTH = 10_000;
export const MAX_OBJECTS = 20_000;
export const MAX_STYLE_LENGTH = 100;
export const MIN_FONT_SIZE = 1;
export const MAX_FONT_SIZE = 1000;
export const MAX_PATH_POINTS = 4000;

export function sanitizePoints(points: readonly number[]): number[] {
  if (
    points.length < 4 ||
    points.length > MAX_PATH_POINTS ||
    points.length % 2 !== 0
  )
    throw new RangeError("points must contain 4–4000 x,y values.");
  return points.map((value) => coordinate(value, "points"));
}

export class BoardFullError extends Error {
  readonly code = "board_full";

  constructor() {
    super(`A board holds at most ${String(MAX_OBJECTS)} objects.`);
    this.name = "BoardFullError";
  }
}

export function finite(value: number, field: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${field} must be a finite number.`);
  }
  return value;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function coordinate(value: number, field: string): number {
  return clamp(finite(value, field), -MAX_COORDINATE, MAX_COORDINATE);
}

export function size(value: number, field: string): number {
  return clamp(finite(value, field), 0, MAX_COORDINATE);
}

export function limitText(text: string): string {
  // Count code points, like the JSON Schema maxLength, so a cut never splits a surrogate pair.
  const points = Array.from(text);
  return points.length > MAX_TEXT_LENGTH
    ? points.slice(0, MAX_TEXT_LENGTH).join("")
    : text;
}

export function sanitizeStyle(style: Style): Style {
  const result: Style = {};
  if (style.fill !== undefined)
    result.fill = style.fill.slice(0, MAX_STYLE_LENGTH);
  if (style.stroke !== undefined)
    result.stroke = style.stroke.slice(0, MAX_STYLE_LENGTH);
  if (style.strokeWidth !== undefined)
    result.strokeWidth = clamp(
      finite(style.strokeWidth, "style.strokeWidth"),
      1,
      24,
    );
  if (style.fontSize !== undefined) {
    result.fontSize = clamp(
      finite(style.fontSize, "style.fontSize"),
      MIN_FONT_SIZE,
      MAX_FONT_SIZE,
    );
  }
  if (style.align !== undefined) {
    if (!TEXT_ALIGNS.includes(style.align))
      throw new RangeError("style.align is not supported.");
    result.align = style.align;
  }
  return result;
}

export function sanitizeEndpoint(endpoint: Endpoint, field: string): Endpoint {
  if (!ANCHORS.includes(endpoint.anchor))
    throw new RangeError(`${field}.anchor is not supported.`);
  return {
    objectId: endpoint.objectId,
    anchor: endpoint.anchor,
    x: coordinate(endpoint.x, `${field}.x`),
    y: coordinate(endpoint.y, `${field}.y`),
  };
}
