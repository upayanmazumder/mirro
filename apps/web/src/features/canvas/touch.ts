import type { Point } from "@mirro/board-model";
import { toCanvas, zoomAt, type Camera } from "./camera";

/** How long a finger rests on the canvas before it opens the menu. */
export const LONG_PRESS_MS = 500;
/** How far the finger may drift, in screen pixels, before it counts as a drag. */
export const LONG_PRESS_SLOP = 8;

export interface LongPress {
  /** Starts the timer at the finger's first position. */
  start: (at: Point) => void;
  /** Cancels the timer when the finger drifts further than the slop. */
  move: (at: Point) => void;
  cancel: () => void;
}

/** Fires `onFire` once when a finger stays within the slop for the delay. */
export function createLongPress(
  onFire: (at: Point) => void,
  delay = LONG_PRESS_MS,
  slop = LONG_PRESS_SLOP,
): LongPress {
  let timer: number | null = null;
  let origin: Point = { x: 0, y: 0 };
  const cancel = () => {
    clearTimeout(timer ?? undefined);
    timer = null;
  };
  return {
    start: (at) => {
      cancel();
      origin = at;
      timer = window.setTimeout(() => {
        timer = null;
        onFire(origin);
      }, delay);
    },
    move: (at) => {
      if (timer !== null && Math.hypot(at.x - origin.x, at.y - origin.y) > slop)
        cancel();
    },
    cancel,
  };
}

export type Fingers = readonly [Point, Point];

function middle([a, b]: Fingers): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function spread([a, b]: Fingers): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Moves the camera so the canvas point that was under the old midpoint stays under the new one,
 * and scales the zoom by how far the fingers moved apart. Fingers that sit on one spot only pan.
 */
export function pinchCamera(
  camera: Camera,
  from: Fingers,
  to: Fingers,
): Camera {
  const before = spread(from);
  const factor = before < 1 ? 1 : spread(to) / before;
  const start = middle(from);
  const end = middle(to);
  // Zoom around the old midpoint, then slide the view by the midpoint's travel.
  const zoomed = zoomAt(camera, start, camera.zoom * factor);
  const anchor = toCanvas(camera, start);
  return {
    x: anchor.x - end.x / zoomed.zoom,
    y: anchor.y - end.y / zoomed.zoom,
    zoom: zoomed.zoom,
  };
}
