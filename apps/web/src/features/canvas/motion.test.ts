import { afterEach, describe, expect, it, vi } from "vitest";
import { centerOn } from "./camera";
import { animateCamera, interpolate } from "./motion";
import { createCanvasStore } from "./store";

const from = { x: 0, y: 0, zoom: 1 };
const to = { x: 100, y: -50, zoom: 2 };

describe("interpolate", () => {
  it("starts at from and ends at to", () => {
    expect(interpolate(from, to, 0)).toEqual(from);
    expect(interpolate(from, to, 1)).toEqual(to);
    expect(interpolate(from, to, 0.5).x).toBeGreaterThan(50);
  });
});

describe("centerOn", () => {
  it("puts the point in the middle of the screen", () => {
    expect(
      centerOn({ x: 0, y: 0, zoom: 2 }, { x: 100, y: 100 }, 400, 200),
    ).toEqual({
      x: 0,
      y: 50,
      zoom: 2,
    });
  });
});

describe("animateCamera", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("jumps when the user asks for reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const store = createCanvasStore(from);
    animateCamera(store, to);
    expect(store.getState().camera).toEqual(to);
  });

  it("animates over frames and stops when the user moves the camera", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
      frames.push(callback),
    );
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const now = performance.now();
    const store = createCanvasStore(from);
    animateCamera(store, to);
    frames.shift()?.(now + 100);
    const middle = store.getState().camera;
    expect(middle.x).toBeGreaterThan(0);
    expect(middle.x).toBeLessThan(100);
    frames.shift()?.(now + 300);
    expect(store.getState().camera).toEqual(to);

    animateCamera(store, from);
    store.getState().setCamera({ x: 7, y: 7, zoom: 1 });
    frames.shift()?.(now + 400);
    expect(store.getState().camera).toEqual({ x: 7, y: 7, zoom: 1 });
  });
});
