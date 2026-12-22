import { unionBounds, type Rect } from "@mirro/board-model";
import { clampZoom, DEFAULT_CAMERA, fitRect, type Camera } from "./camera";

const key = (boardId: string) => `mirro.camera.${boardId}`;

/** Room around the content on first open, so the floating dock and buttons do not cover notes. */
const FIRST_OPEN_MARGIN = 96;

function hasStoredCamera(boardId: string): boolean {
  try {
    return localStorage.getItem(key(boardId)) !== null;
  } catch {
    return false;
  }
}

/**
 * Returns the camera that shows all content on the first open of a board on this device, at 100% or less.
 * Returns null when the board has a stored camera, when the user already moved the view, or when it is empty.
 */
export function firstOpenCamera(
  boardId: string,
  current: Camera,
  rects: readonly Rect[],
  width: number,
  height: number,
): Camera | null {
  if (current !== DEFAULT_CAMERA || hasStoredCamera(boardId)) return null;
  const box = unionBounds(rects);
  return box === null ? null : fitRect(box, width, height, FIRST_OPEN_MARGIN);
}

/** Reads the last camera for the board. A missing or broken entry gives the default camera. */
export function loadCamera(boardId: string): Camera {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(key(boardId)) ?? "null",
    );
    if (typeof value !== "object" || value === null) return DEFAULT_CAMERA;
    const { x, y, zoom } = value as Record<string, unknown>;
    if (
      typeof x !== "number" ||
      typeof y !== "number" ||
      typeof zoom !== "number"
    )
      return DEFAULT_CAMERA;
    if (![x, y, zoom].every(Number.isFinite)) return DEFAULT_CAMERA;
    return { x, y, zoom: clampZoom(zoom) };
  } catch {
    return DEFAULT_CAMERA;
  }
}

export function saveCamera(boardId: string, camera: Camera): void {
  try {
    localStorage.setItem(key(boardId), JSON.stringify(camera));
  } catch {
    // Storage can be full or blocked. The camera is a convenience, so the board works without it.
  }
}
