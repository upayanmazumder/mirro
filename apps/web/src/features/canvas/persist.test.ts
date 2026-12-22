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
    expect(fitted?.zoom).toBeCloseTo((1000 - 96 * 2) / 4000);
    expect(fitted?.x).toBeLessThan(0);
  });

  it("does not zoom out past half size on a board with many objects", () => {
    const grid = Array.from({ length: 400 }, (_, index) => ({
      x: (index % 40) * 220,
      y: Math.floor(index / 40) * 220,
      w: 200,
      h: 200,
    }));
    expect(firstOpenCamera("b1", DEFAULT_CAMERA, grid, 1000, 800)).toEqual({
      x: -192,
      y: -192,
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
