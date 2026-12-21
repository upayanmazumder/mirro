import { describe, expect, it } from "vitest";
import {
  contains,
  handleAt,
  handlePoint,
  rectBetween,
  resizeRect,
} from "./resize";

const box = { x: 0, y: 0, w: 100, h: 50 };

describe("resize handles", () => {
  it("places eight handles on the box", () => {
    expect(handlePoint(box, "nw")).toEqual({ x: 0, y: 0 });
    expect(handlePoint(box, "e")).toEqual({ x: 100, y: 25 });
    expect(handlePoint(box, "s")).toEqual({ x: 50, y: 50 });
    expect(handleAt(box, { x: 98, y: 52 }, 4)).toBe("se");
    expect(handleAt(box, { x: 50, y: 25 }, 4)).toBeNull();
  });

  it("moves only the dragged sides", () => {
    expect(resizeRect(box, "e", { x: 150, y: 999 }, false)).toEqual({
      x: 0,
      y: 0,
      w: 150,
      h: 50,
    });
    expect(resizeRect(box, "nw", { x: 20, y: 10 }, false)).toEqual({
      x: 20,
      y: 10,
      w: 80,
      h: 40,
    });
  });

  it("flips past the opposite side and keeps a minimum size", () => {
    expect(resizeRect(box, "w", { x: 130, y: 0 }, false)).toEqual({
      x: 100,
      y: 0,
      w: 30,
      h: 50,
    });
    expect(resizeRect(box, "s", { x: 0, y: 0 }, false).h).toBe(1);
  });

  it("keeps the aspect ratio with Shift", () => {
    expect(resizeRect(box, "se", { x: 200, y: 60 }, true)).toEqual({
      x: 0,
      y: 0,
      w: 200,
      h: 100,
    });
    expect(resizeRect(box, "nw", { x: -100, y: 40 }, true)).toEqual({
      x: -100,
      y: -50,
      w: 200,
      h: 100,
    });
    expect(resizeRect(box, "e", { x: 200, y: 0 }, true)).toEqual({
      x: 0,
      y: -25,
      w: 200,
      h: 100,
    });
    expect(resizeRect(box, "n", { x: 0, y: -50 }, true)).toEqual({
      x: -50,
      y: -50,
      w: 200,
      h: 100,
    });
  });

  it("builds and compares boxes", () => {
    expect(rectBetween({ x: 10, y: 0 }, { x: 0, y: 20 })).toEqual({
      x: 0,
      y: 0,
      w: 10,
      h: 20,
    });
    expect(contains(box, { x: 10, y: 10, w: 10, h: 10 })).toBe(true);
    expect(contains(box, { x: 95, y: 10, w: 10, h: 10 })).toBe(false);
  });
});
