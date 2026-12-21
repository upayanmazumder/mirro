import type { Point, Rect } from "@mirro/board-model";

/** The canvas point at the top-left screen corner, and the screen pixels per canvas unit. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;
const ZOOM_BUCKETS = [0.25, 0.5, 1, 2, 4] as const;

export const DEFAULT_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function toCanvas(camera: Camera, screen: Point): Point {
  return {
    x: camera.x + screen.x / camera.zoom,
    y: camera.y + screen.y / camera.zoom,
  };
}

export function toScreen(camera: Camera, point: Point): Point {
  return {
    x: (point.x - camera.x) * camera.zoom,
    y: (point.y - camera.y) * camera.zoom,
  };
}

/** Changes the zoom and keeps the canvas point under the screen point in place. */
export function zoomAt(camera: Camera, screen: Point, zoom: number): Camera {
  const next = clampZoom(zoom);
  const anchor = toCanvas(camera, screen);
  return {
    x: anchor.x - screen.x / next,
    y: anchor.y - screen.y / next,
    zoom: next,
  };
}

/** Moves the view by a distance in screen pixels. */
export function panBy(camera: Camera, dx: number, dy: number): Camera {
  return {
    x: camera.x - dx / camera.zoom,
    y: camera.y - dy / camera.zoom,
    zoom: camera.zoom,
  };
}

/** Converts a wheel delta to a zoom factor. Trackpad pinch arrives as a wheel event with ctrlKey. */
export function wheelZoomFactor(deltaY: number): number {
  const step = Math.max(-50, Math.min(50, deltaY));
  return Math.exp(-step * 0.01);
}

export function viewport(camera: Camera, width: number, height: number): Rect {
  return {
    x: camera.x,
    y: camera.y,
    w: width / camera.zoom,
    h: height / camera.zoom,
  };
}

/** Returns the camera at the same zoom that puts the point in the middle of the screen. */
export function centerOn(
  camera: Camera,
  point: Point,
  width: number,
  height: number,
): Camera {
  return {
    x: point.x - width / (2 * camera.zoom),
    y: point.y - height / (2 * camera.zoom),
    zoom: camera.zoom,
  };
}

/** Returns the camera that shows the whole rectangle in the screen, with a margin in pixels. */
export function fitRect(
  rect: Rect,
  width: number,
  height: number,
  margin = 48,
): Camera {
  const zoom = clampZoom(
    Math.min(
      (width - margin * 2) / Math.max(rect.w, 1),
      (height - margin * 2) / Math.max(rect.h, 1),
      1,
    ),
  );
  return {
    x: rect.x + rect.w / 2 - width / (2 * zoom),
    y: rect.y + rect.h / 2 - height / (2 * zoom),
    zoom,
  };
}

/** Picks the smallest cached bitmap scale that keeps an object sharp at this pixel scale. */
export function zoomBucket(scale: number): number {
  return ZOOM_BUCKETS.find((bucket) => bucket >= scale) ?? 4;
}
