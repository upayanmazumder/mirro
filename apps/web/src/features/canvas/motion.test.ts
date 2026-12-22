import { afterEach, describe, expect, it, vi } from "vitest";
import { centerOn } from "./camera";
import {
  animateCamera,
  APPEAR_MS,
  appearProgress,
  appearScale,
  ARRANGE_MS,
  ArrangeMotion,
  interpolate,
} from "./motion";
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

describe("ArrangeMotion", () => {
  const change = (field: "x" | "y", before: number, after: number) => ({
    id: "a",
    field,
    before,
    after,
  });

  it("moves an object from its old place to its new place, once", () => {
    const motion = new ArrangeMotion();
    const started = vi.fn();
    motion.subscribe(started);
    motion.play([change("x", 0, 100), change("y", 50, 50)], 0);
    expect(started).toHaveBeenCalledOnce();
    expect(motion.advance(0)).toBe(true);
    expect(motion.offset("a", 0)).toEqual({ x: -100, y: 0 });
    expect(motion.offset("a", ARRANGE_MS / 2)?.x).toBeGreaterThan(-50);
    expect(motion.offset("b", 0)).toBeNull();
    expect(motion.advance(ARRANGE_MS)).toBe(false);
    expect(motion.offset("a", ARRANGE_MS)).toBeNull();
  });

  it("ignores changes that do not move objects", () => {
    const motion = new ArrangeMotion();
    motion.play([{ id: "a", field: "text", before: "x", after: "y" }], 0);
    expect(motion.advance(0)).toBe(false);
  });

  it("does nothing with reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const motion = new ArrangeMotion();
    motion.play([change("x", 0, 100)], 0);
    expect(motion.advance(0)).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("appear motion", () => {
  it("grows from 96% and fades in over 200 ms, then stops", () => {
    expect(appearProgress(1000, 1000)).toBe(0);
    expect(appearScale(0)).toBeCloseTo(0.96);
    const mid = appearProgress(1000, 1100);
    expect(mid).toBeGreaterThan(0.5);
    expect(mid).toBeLessThan(1);
    expect(appearProgress(1000, 1000 + APPEAR_MS)).toBe(1);
    expect(appearScale(1)).toBe(1);
  });

  it("skips old objects and creation times in the future", () => {
    expect(appearProgress(0, 50_000)).toBe(1);
    expect(appearProgress(5000, 1000)).toBe(1);
  });

  it("shows the final frame under reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(appearProgress(1000, 1000)).toBe(1);
    vi.unstubAllGlobals();
  });
});
