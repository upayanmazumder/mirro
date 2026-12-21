import type { Point } from "@mirro/board-model";

/** The canvas camera, as the presence overlay needs it. Screen points are relative to the overlay's top-left corner. */
export type OverlayCamera = {
  zoom: number;
  toScreen: (point: Point) => Point;
  toWorld: (point: Point) => Point;
};

export const IDENTITY_CAMERA: OverlayCamera = {
  zoom: 1,
  toScreen: (point) => point,
  toWorld: (point) => point,
};
