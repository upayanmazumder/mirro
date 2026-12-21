import { clampZoom, DEFAULT_CAMERA, type Camera } from "./camera";

const key = (boardId: string) => `mirro.camera.${boardId}`;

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
