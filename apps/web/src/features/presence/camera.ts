import type { Point } from "@mirro/board-model";

/**
 * The canvas camera. A board point p shows at ((p.x - x) * zoom, (p.y - y) * zoom),
 * relative to the overlay's top-left corner.
 */
export type OverlayCamera = { x: number; y: number; zoom: number };

export function toScreen(camera: OverlayCamera, point: Point): Point {
  return {
    x: (point.x - camera.x) * camera.zoom,
    y: (point.y - camera.y) * camera.zoom,
  };
}

export function toWorld(camera: OverlayCamera, point: Point): Point {
  return {
    x: point.x / camera.zoom + camera.x,
    y: point.y / camera.zoom + camera.y,
  };
}
