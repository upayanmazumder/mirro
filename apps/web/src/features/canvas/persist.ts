import { unionBounds, type Rect } from "@mirro/board-model";
import { clampZoom, DEFAULT_CAMERA, fitRect, type Camera } from "./camera";

const key = (boardId: string) => `mirro.camera.${boardId}`;

/** Room around the content on first open, so the floating dock and buttons do not cover notes. */
const FIRST_OPEN_MARGIN = 96;
/** On a small canvas the room is this share of the shorter side, so the margin does not eat the view. */
const FIRST_OPEN_MARGIN_SHARE = 0.08;
/**
 * Above this many objects the first view does not zoom out past `MIN_FIRST_ZOOM`.
 * Showing all of a large board paints every object on each pan frame.
 */
const LARGE_BOARD_OBJECTS = 300;
/** Canvases narrower than this keep the first view readable instead of fitting everything. */
const PHONE_WIDTH = 768;
const MIN_FIRST_ZOOM = 0.5;

function hasStoredCamera(boardId: string): boolean {
  try {
    return localStorage.getItem(key(boardId)) !== null;
  } catch {
    return false;
  }
}

/**
 * Returns the camera that shows all content on the first open of a board on this device, at 100% or less.
 * A large board, or a canvas narrower than a tablet, never opens below 50%. When the content does not fit
 * at 50%, the view starts at the content's top-left corner, where a reader starts.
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
  const margin = Math.min(
    FIRST_OPEN_MARGIN,
    FIRST_OPEN_MARGIN_SHARE * Math.min(width, height),
  );
  const fitted = fitRect(box, width, height, margin);
  const keepsReadable =
    rects.length > LARGE_BOARD_OBJECTS || width < PHONE_WIDTH;
  if (!keepsReadable || fitted.zoom >= MIN_FIRST_ZOOM) return fitted;
  const room = margin / MIN_FIRST_ZOOM;
  return { x: box.x - room, y: box.y - room, zoom: MIN_FIRST_ZOOM };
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
