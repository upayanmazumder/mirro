import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CAMERA } from "./camera";
import { firstOpenCamera, loadCamera, saveCamera } from "./persist";

describe("camera persistence", () => {
  afterEach(() => localStorage.clear());

  it("saves and loads the camera per board", () => {
    saveCamera("b1", { x: 10, y: -5, zoom: 20 });
    expect(loadCamera("b1")).toEqual({ x: 10, y: -5, zoom: 8 });
    expect(loadCamera("b2")).toEqual(DEFAULT_CAMERA);
  });

  it("fits all content on the first open, at 100% or less", () => {
    const small = [{ x: 100, y: 100, w: 200, h: 100 }];
    expect(firstOpenCamera("b1", loadCamera("b1"), small, 1000, 800)).toEqual({
      x: -300,
      y: -250,
      zoom: 1,
    });
    const wide = [
      { x: 0, y: 0, w: 100, h: 100 },
      { x: 3900, y: 0, w: 100, h: 100 },
    ];
    const fitted = firstOpenCamera("b1", DEFAULT_CAMERA, wide, 1000, 800);
    // The room is 8% of the shorter side on an 800 px tall canvas.
    expect(fitted?.zoom).toBeCloseTo((1000 - 64 * 2) / 4000);
    expect(fitted?.x).toBeLessThan(0);
  });

  it("keeps the full 96 px of room on a large canvas", () => {
    const wide = [
      { x: 0, y: 0, w: 100, h: 100 },
      { x: 3900, y: 0, w: 100, h: 100 },
    ];
    const fitted = firstOpenCamera("b1", DEFAULT_CAMERA, wide, 2400, 1600);
    expect(fitted?.zoom).toBeCloseTo((2400 - 96 * 2) / 4000);
  });

  it("scales the room with the canvas on a phone and does not open below half size", () => {
    const retro = [{ x: 0, y: 0, w: 1000, h: 600 }];
    // Fitting 1000 units into 375 px would give 31%, and the old 96 px margin gave 19%.
    const camera = firstOpenCamera("b1", DEFAULT_CAMERA, retro, 375, 640);
    expect(camera?.zoom).toBe(0.5);
    // The view starts at the top-left corner of the content with the scaled room (8% of 375 = 30 px).
    expect(camera?.x).toBeCloseTo(-60);
    expect(camera?.y).toBeCloseTo(-60);
  });

  it("fits the whole board on a phone when it is readable at half size or more", () => {
    const small = [{ x: 0, y: 0, w: 600, h: 400 }];
    const camera = firstOpenCamera("b1", DEFAULT_CAMERA, small, 375, 640);
    expect(camera?.zoom).toBeCloseTo((375 - 30 * 2) / 600);
    expect(camera?.zoom).toBeGreaterThanOrEqual(0.5);
  });

  it("still fits the whole board on a tablet and wider", () => {
    const retro = [{ x: 0, y: 0, w: 3000, h: 600 }];
    const camera = firstOpenCamera("b1", DEFAULT_CAMERA, retro, 768, 900);
    // The room is 8% of the 768 px side.
    expect(camera?.zoom).toBeCloseTo((768 - 61.44 * 2) / 3000);
    expect(camera?.zoom).toBeLessThan(0.5);
  });

  it("does not zoom out past half size on a board with many objects", () => {
    const grid = Array.from({ length: 400 }, (_, index) => ({
      x: (index % 40) * 220,
      y: Math.floor(index / 40) * 220,
      w: 200,
      h: 200,
    }));
    expect(firstOpenCamera("b1", DEFAULT_CAMERA, grid, 1000, 800)).toEqual({
      x: -128,
      y: -128,
      zoom: 0.5,
    });
  });

  it("keeps a stored camera, a moved view, and an empty board as they are", () => {
    const rects = [{ x: 0, y: 0, w: 100, h: 100 }];
    saveCamera("b1", { x: 5, y: 5, zoom: 2 });
    expect(firstOpenCamera("b1", loadCamera("b1"), rects, 1000, 800)).toBe(
      null,
    );
    expect(
      firstOpenCamera("b2", { x: 40, y: 0, zoom: 1 }, rects, 1000, 800),
    ).toBe(null);
    expect(firstOpenCamera("b2", loadCamera("b2"), [], 1000, 800)).toBe(null);
  });

  it("ignores broken entries", () => {
    localStorage.setItem("mirro.camera.b1", "{");
    expect(loadCamera("b1")).toEqual(DEFAULT_CAMERA);
    localStorage.setItem(
      "mirro.camera.b1",
      JSON.stringify({ x: "1", y: 0, zoom: 1 }),
    );
    expect(loadCamera("b1")).toEqual(DEFAULT_CAMERA);
    localStorage.setItem("mirro.camera.b1", "null");
    expect(loadCamera("b1")).toEqual(DEFAULT_CAMERA);
  });
});
