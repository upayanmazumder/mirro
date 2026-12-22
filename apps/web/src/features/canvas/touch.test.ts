import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toCanvas, type Camera } from "./camera";
import {
  createLongPress,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP,
  pinchCamera,
} from "./touch";

describe("createLongPress", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires once at 500 ms with the point where the finger landed", () => {
    const fire = vi.fn();
    const press = createLongPress(fire);
    press.start({ x: 40, y: 60 });
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fire).toHaveBeenCalledExactlyOnceWith({ x: 40, y: 60 });
    vi.advanceTimersByTime(2000);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("keeps waiting while the finger drifts within 8 px", () => {
    const fire = vi.fn();
    const press = createLongPress(fire);
    press.start({ x: 0, y: 0 });
    press.move({ x: LONG_PRESS_SLOP, y: 0 });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("cancels when the finger moves further than 8 px from where it landed", () => {
    const fire = vi.fn();
    const press = createLongPress(fire);
    press.start({ x: 0, y: 0 });
    press.move({ x: 5, y: 5 });
    press.move({ x: 6, y: 6 });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(fire).not.toHaveBeenCalled();
  });

  it("cancels when the finger lifts early, and a new press starts fresh", () => {
    const fire = vi.fn();
    const press = createLongPress(fire);
    press.start({ x: 1, y: 1 });
    vi.advanceTimersByTime(300);
    press.cancel();
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(fire).not.toHaveBeenCalled();
    press.start({ x: 2, y: 2 });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(fire).toHaveBeenCalledExactlyOnceWith({ x: 2, y: 2 });
  });
});

describe("pinchCamera", () => {
  const camera: Camera = { x: 100, y: 50, zoom: 1 };

  it("zooms by the change in finger spread and keeps the midpoint's canvas point still", () => {
    const from = [
      { x: 100, y: 200 },
      { x: 200, y: 200 },
    ] as const;
    const to = [
      { x: 50, y: 200 },
      { x: 250, y: 200 },
    ] as const;
    const next = pinchCamera(camera, from, to);
    expect(next.zoom).toBeCloseTo(2);
    // The canvas point that was under the midpoint (150, 200) is still under it.
    const under = toCanvas(camera, { x: 150, y: 200 });
    const after = toCanvas(next, { x: 150, y: 200 });
    expect(after.x).toBeCloseTo(under.x);
    expect(after.y).toBeCloseTo(under.y);
  });

  it("pans by the midpoint's travel when the spread stays", () => {
    const from = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ] as const;
    const to = [
      { x: 130, y: 120 },
      { x: 230, y: 120 },
    ] as const;
    const next = pinchCamera({ x: 0, y: 0, zoom: 2 }, from, to);
    expect(next.zoom).toBe(2);
    // Fingers moved 30 right and 20 down, so the content follows and the view shifts the other way.
    expect(next.x).toBeCloseTo(-15);
    expect(next.y).toBeCloseTo(-10);
  });

  it("moves the zoomed point with the midpoint", () => {
    const from = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ] as const;
    const to = [
      { x: 150, y: 150 },
      { x: 350, y: 150 },
    ] as const;
    const next = pinchCamera(camera, from, to);
    const under = toCanvas(camera, { x: 150, y: 100 });
    const after = toCanvas(next, { x: 250, y: 150 });
    expect(next.zoom).toBeCloseTo(2);
    expect(after.x).toBeCloseTo(under.x);
    expect(after.y).toBeCloseTo(under.y);
  });

  it("keeps the zoom within its limits", () => {
    const from = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ] as const;
    const to = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
    ] as const;
    expect(pinchCamera(camera, from, to).zoom).toBe(8);
  });
});
