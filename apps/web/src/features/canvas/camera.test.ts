import { describe, expect, it } from "vitest";
import {
  clampZoom,
  DEFAULT_CAMERA,
  fitRect,
  MAX_ZOOM,
  MIN_ZOOM,
  panBy,
  toCanvas,
  toScreen,
  viewport,
  wheelZoomFactor,
  zoomAt,
  zoomBucket,
} from "./camera";

describe("camera", () => {
  it("converts between screen and canvas points", () => {
    const camera = { x: 100, y: 50, zoom: 2 };
    expect(toCanvas(camera, { x: 20, y: 10 })).toEqual({ x: 110, y: 55 });
    expect(toScreen(camera, { x: 110, y: 55 })).toEqual({ x: 20, y: 10 });
  });

  it("clamps the zoom from 0.05 to 8", () => {
    expect(clampZoom(0.001)).toBe(MIN_ZOOM);
    expect(clampZoom(20)).toBe(MAX_ZOOM);
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it("keeps the point under the cursor in place when it zooms", () => {
    const camera = { x: 10, y: 20, zoom: 1 };
    const screen = { x: 300, y: 200 };
    const before = toCanvas(camera, screen);
    const zoomed = zoomAt(camera, screen, 4);
    expect(zoomed.zoom).toBe(4);
    expect(toCanvas(zoomed, screen)).toEqual(before);
    expect(zoomAt(camera, screen, 100).zoom).toBe(MAX_ZOOM);
  });

  it("pans by screen pixels", () => {
    expect(panBy({ x: 0, y: 0, zoom: 2 }, 10, -20)).toEqual({
      x: -5,
      y: 10,
      zoom: 2,
    });
  });

  it("turns wheel deltas into bounded zoom factors", () => {
    expect(wheelZoomFactor(0)).toBe(1);
    expect(wheelZoomFactor(-10)).toBeGreaterThan(1);
    expect(wheelZoomFactor(10)).toBeLessThan(1);
    expect(wheelZoomFactor(1000)).toBe(wheelZoomFactor(50));
  });

  it("returns the visible canvas rectangle", () => {
    expect(viewport({ x: 5, y: 5, zoom: 0.5 }, 800, 600)).toEqual({
      x: 5,
      y: 5,
      w: 1600,
      h: 1200,
    });
  });

  it("fits a rectangle in the screen and centers it", () => {
    const camera = fitRect({ x: 0, y: 0, w: 1000, h: 500 }, 548, 600, 24);
    expect(camera.zoom).toBeCloseTo(0.5);
    const middle = toScreen(camera, { x: 500, y: 250 });
    expect(middle.x).toBeCloseTo(274);
    expect(middle.y).toBeCloseTo(300);
    expect(fitRect({ x: 0, y: 0, w: 10, h: 10 }, 800, 600).zoom).toBe(1);
    expect(DEFAULT_CAMERA.zoom).toBe(1);
  });

  it("picks a bitmap bucket at or above the scale", () => {
    expect(zoomBucket(0.1)).toBe(0.25);
    expect(zoomBucket(0.5)).toBe(0.5);
    expect(zoomBucket(1.2)).toBe(2);
    expect(zoomBucket(8)).toBe(4);
  });
});
