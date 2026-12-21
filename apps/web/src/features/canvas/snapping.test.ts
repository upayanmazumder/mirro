import { describe, expect, it } from "vitest";
import { snapPoint, snapRect } from "./snapping";

const other = { x: 100, y: 100, w: 100, h: 50 };

describe("snapping", () => {
  it("snaps a box edge to the nearest line within the threshold", () => {
    const snap = snapRect({ x: 205, y: 300, w: 40, h: 40 }, [other], 8);
    expect(snap.dx).toBe(-5);
    expect(snap.dy).toBe(0);
    expect(snap.guides).toEqual({ x: 200, y: null });
  });

  it("aligns centers and picks the closest line on each axis", () => {
    const snap = snapRect({ x: 128, y: 103, w: 40, h: 40 }, [other], 8);
    expect(snap.dx).toBe(2);
    expect(snap.dy).toBe(2);
    expect(snap.guides).toEqual({ x: 150, y: 125 });
  });

  it("does not snap past the threshold or with no other boxes", () => {
    expect(snapRect({ x: 220, y: 300, w: 10, h: 10 }, [other], 8)).toEqual({
      dx: 0,
      dy: 0,
      guides: { x: null, y: null },
    });
    expect(snapRect(other, [], 8).dx).toBe(0);
  });

  it("snaps a dragged point", () => {
    expect(snapPoint({ x: 197, y: 156 }, [other], 6)).toEqual({
      point: { x: 200, y: 150 },
      guides: { x: 200, y: 150 },
    });
  });
});
