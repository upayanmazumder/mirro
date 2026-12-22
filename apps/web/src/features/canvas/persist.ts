import { unionBounds, type Rect } from "@mirro/board-model";
import { clampZoom, DEFAULT_CAMERA, fitRect, type Camera } from "./camera";

const key = (boardId: string) => `mirro.camera.${boardId}`;

/** Room around the content on first open, so the floating dock and buttons do not cover notes. */
const FIRST_OPEN_MARGIN = 96;
/**
 * Above this many objects the first view does not zoom out past `LARGE_BOARD_ZOOM`.
 * Showing all of a large board paints every object on each pan frame.
 */
const LARGE_BOARD_OBJECTS = 300;
const LARGE_BOARD_ZOOM = 0.5;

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
  if (box === null) return null;
  const fitted = fitRect(box, width, height, FIRST_OPEN_MARGIN);
  if (rects.length <= LARGE_BOARD_OBJECTS || fitted.zoom >= LARGE_BOARD_ZOOM)
    return fitted;
  // Start at the content's top-left corner, where a reader starts.
  const margin = FIRST_OPEN_MARGIN / LARGE_BOARD_ZOOM;
  return { x: box.x - margin, y: box.y - margin, zoom: LARGE_BOARD_ZOOM };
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
