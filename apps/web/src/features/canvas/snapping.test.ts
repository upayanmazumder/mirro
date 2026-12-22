import { describe, expect, it } from "vitest";
import { snapPoint, snapRect } from "./snapping";

const other = { x: 100, y: 100, w: 100, h: 50 };

describe("snapping", () => {
  it("snaps a box edge to the nearest line within the threshold", () => {
    const snap = snapRect({ x: 205, y: 300, w: 40, h: 40 }, [other], 8);
    expect(snap.dx).toBe(-5);
    expect(snap.dy).toBe(0);
    expect(snap.guides).toEqual({ x: 200, y: null, gaps: [] });
  });

  it("aligns centers and picks the closest line on each axis", () => {
    const snap = snapRect({ x: 128, y: 103, w: 40, h: 40 }, [other], 8);
    expect(snap.dx).toBe(2);
    expect(snap.dy).toBe(2);
    expect(snap.guides).toEqual({ x: 150, y: 125, gaps: [] });
  });

  it("does not snap past the threshold or with no other boxes", () => {
    expect(snapRect({ x: 220, y: 300, w: 10, h: 10 }, [other], 8)).toEqual({
      dx: 0,
      dy: 0,
      guides: { x: null, y: null, gaps: [] },
    });
    expect(snapRect(other, [], 8).dx).toBe(0);
  });

  it("snaps a dragged point", () => {
    expect(snapPoint({ x: 197, y: 156 }, [other], 6)).toEqual({
      point: { x: 200, y: 150 },
      guides: { x: 200, y: 150, gaps: [] },
    });
  });
});

describe("equal spacing", () => {
  // Two boxes in one row, 300 units apart. The moving box is 100 wide, so equal spaces are 100 each.
  const left = { x: 0, y: 0, w: 100, h: 100 };
  const right = { x: 400, y: 0, w: 100, h: 100 };

  it("centers a box between its two neighbors and reports both spaces", () => {
    const snap = snapRect({ x: 205, y: 10, w: 100, h: 60 }, [left, right], 8);
    expect(snap.dx).toBe(-5);
    expect(snap.guides.gaps).toEqual([
      { axis: "x", from: 100, to: 200, at: 40, distance: 100 },
      { axis: "x", from: 300, to: 400, at: 40, distance: 100 },
    ]);
  });

  it("continues the space between a neighbor and the next box", () => {
    const middle = { x: 160, y: 0, w: 100, h: 100 };
    // Left to middle is 60 apart, so the moving box snaps to 60 after the middle box.
    const snap = snapRect({ x: 324, y: 300, w: 80, h: 80 }, [left, middle], 8);
    expect(snap.dx).toBe(0);
    const row = snapRect({ x: 324, y: 20, w: 80, h: 80 }, [left, middle], 8);
    expect(row.dx).toBe(-4);
    expect(row.guides.gaps).toEqual([
      { axis: "x", from: 100, to: 160, at: 50, distance: 60 },
      { axis: "x", from: 260, to: 320, at: 60, distance: 60 },
    ]);
  });

  it("finds spaces in a column on the y axis", () => {
    const top = { x: 0, y: 0, w: 100, h: 100 };
    const bottom = { x: 0, y: 300, w: 100, h: 100 };
    const snap = snapRect({ x: 0, y: 172, w: 100, h: 50 }, [top, bottom], 8);
    expect(snap.dy).toBe(3);
    expect(snap.guides.gaps).toEqual([
      { axis: "y", from: 100, to: 175, at: 50, distance: 75 },
      { axis: "y", from: 225, to: 300, at: 50, distance: 75 },
    ]);
  });

  it("ignores boxes outside the row and spaces past the threshold", () => {
    const below = { x: 400, y: 500, w: 100, h: 100 };
    expect(
      snapRect({ x: 205, y: 10, w: 100, h: 60 }, [left, below], 8).guides.gaps,
    ).toEqual([]);
    expect(
      snapRect({ x: 230, y: 10, w: 100, h: 60 }, [left, right], 8).guides.gaps,
    ).toEqual([]);
  });

  it("prefers a closer line alignment over equal spacing", () => {
    // Equal spacing needs a move of 3. The right edge is 2 away from the marker's right edge at 301.
    const marker = { x: 297, y: 400, w: 4, h: 4 };
    const snap = snapRect(
      { x: 203, y: 10, w: 100, h: 60 },
      [left, right, marker],
      8,
    );
    expect(snap.dx).toBe(-2);
    expect(snap.guides).toEqual({ x: 301, y: null, gaps: [] });
  });

  it("draws nearly equal spaces from where the box ends up", () => {
    // The line wins with a move of 2.7 and leaves the box 0.3 from the middle, within the equal range.
    const marker = { x: 296.3, y: 400, w: 4, h: 4 };
    const snap = snapRect(
      { x: 203, y: 10, w: 100, h: 60 },
      [left, right, marker],
      8,
    );
    expect(snap.dx).toBeCloseTo(-2.7);
    expect(snap.guides.gaps.map((gap) => [gap.from, gap.to])).toEqual([
      [100, expect.closeTo(200.3)],
      [expect.closeTo(300.3), 400],
    ]);
  });
});
