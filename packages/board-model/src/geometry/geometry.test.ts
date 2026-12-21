import { describe, expect, it } from "vitest";

import type { BoardObject, ConnectorObject, ShapeObject } from "../types";
import { anchorPoint, connectorPath, endpointPoint } from "./connector";
import { distanceToSegment, hitTest, topmostHit } from "./hit-test";
import { bounds, center, rotatePoint, unionBounds } from "./rect";

function shape(overrides: Partial<ShapeObject>): ShapeObject {
  return {
    id: "s",
    type: "rect",
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    rotation: 0,
    text: "",
    z: "a0",
    parent: null,
    style: {},
    locked: false,
    createdBy: "",
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function connector(overrides: Partial<ConnectorObject>): ConnectorObject {
  return {
    ...shape({ id: "c" }),
    type: "connector",
    from: { objectId: null, anchor: "center", x: 0, y: 0 },
    to: { objectId: null, anchor: "center", x: 100, y: 0 },
    ...overrides,
  };
}

function close(point: { x: number; y: number }, x: number, y: number): void {
  expect(point.x).toBeCloseTo(x);
  expect(point.y).toBeCloseTo(y);
}

describe("rect helpers", () => {
  it("rotates clockwise on screen around a point", () => {
    close(rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 90), 0, 10);
    expect(rotatePoint({ x: 3, y: 4 }, { x: 0, y: 0 }, 360)).toEqual({
      x: 3,
      y: 4,
    });
    expect(center({ x: 10, y: 10, w: 20, h: 40 })).toEqual({ x: 20, y: 30 });
  });

  it("returns the box of a rotated shape", () => {
    expect(bounds(shape({}))).toEqual({ x: 0, y: 0, w: 100, h: 50 });
    const rotated = bounds(shape({ rotation: 90 }));
    expect(rotated.x).toBeCloseTo(25);
    expect(rotated.y).toBeCloseTo(-25);
    expect(rotated.w).toBeCloseTo(50);
    expect(rotated.h).toBeCloseTo(100);
    expect(bounds({ x: 1, y: 2, w: 3, h: 4 })).toEqual({
      x: 1,
      y: 2,
      w: 3,
      h: 4,
    });
  });

  it("returns a connector box as stored", () => {
    expect(bounds(connector({ x: 5, y: 6, w: 7, h: 8, rotation: 45 }))).toEqual(
      { x: 5, y: 6, w: 7, h: 8 },
    );
  });

  it("joins boxes", () => {
    expect(unionBounds([])).toBeNull();
    expect(
      unionBounds([
        { x: 0, y: 0, w: 10, h: 10 },
        { x: -5, y: 20, w: 10, h: 5 },
      ]),
    ).toEqual({ x: -5, y: 0, w: 15, h: 25 });
  });
});

describe("anchors and connectors", () => {
  it("places anchors on the rotated outline", () => {
    const object = shape({});
    expect(anchorPoint(object, "top")).toEqual({ x: 50, y: 0 });
    expect(anchorPoint(object, "right")).toEqual({ x: 100, y: 25 });
    expect(anchorPoint(object, "bottom")).toEqual({ x: 50, y: 50 });
    expect(anchorPoint(object, "left")).toEqual({ x: 0, y: 25 });
    expect(anchorPoint(object, "center")).toEqual({ x: 50, y: 25 });
    close(anchorPoint(shape({ rotation: 90 }), "right"), 50, 75);
  });

  it("follows attached objects and falls back to stored points", () => {
    const target = shape({ id: "t", x: 200, y: 200 });
    const objects = new Map<string, BoardObject>([
      ["t", target],
      ["c2", connector({ id: "c2" })],
    ]);
    const resolve = (id: string) => objects.get(id);
    const link = connector({
      from: { objectId: "missing", anchor: "top", x: 1, y: 2 },
      to: { objectId: "t", anchor: "left", x: 9, y: 9 },
    });
    expect(connectorPath(link, resolve)).toEqual([
      { x: 1, y: 2 },
      { x: 200, y: 225 },
    ]);
    expect(connectorPath(link)).toEqual([
      { x: 1, y: 2 },
      { x: 9, y: 9 },
    ]);
    expect(
      endpointPoint({ objectId: "c2", anchor: "top", x: 3, y: 4 }, resolve),
    ).toEqual({ x: 3, y: 4 });
  });
});

describe("hitTest", () => {
  it("measures the distance to a segment", () => {
    expect(
      distanceToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 }),
    ).toBe(5);
    expect(
      distanceToSegment({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 }),
    ).toBe(5);
    expect(
      distanceToSegment({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 }),
    ).toBe(5);
  });

  it("hits rectangles, rotated rectangles, and ellipses", () => {
    const rect = shape({});
    expect(hitTest(rect, { x: 100, y: 50 })).toBe(true);
    expect(hitTest(rect, { x: 103, y: 25 })).toBe(false);
    expect(hitTest(rect, { x: 103, y: 25 }, { tolerance: 4 })).toBe(true);
    expect(hitTest(shape({ rotation: 90 }), { x: 50, y: -20 })).toBe(true);
    expect(hitTest(shape({ rotation: 90 }), { x: 5, y: 25 })).toBe(false);
    const ellipse = shape({ type: "ellipse" });
    expect(hitTest(ellipse, { x: 50, y: 25 })).toBe(true);
    expect(hitTest(ellipse, { x: 2, y: 2 })).toBe(false);
    expect(
      hitTest(shape({ type: "ellipse", w: 0, h: 0, x: 5, y: 5 }), {
        x: 5,
        y: 5,
      }),
    ).toBe(true);
    expect(
      hitTest(shape({ type: "ellipse", w: 0, h: 0, x: 5, y: 5 }), {
        x: 6,
        y: 5,
      }),
    ).toBe(false);
  });

  it("hits connectors near their path", () => {
    const link = connector({});
    expect(hitTest(link, { x: 50, y: 0 })).toBe(true);
    expect(hitTest(link, { x: 50, y: 3 })).toBe(false);
    expect(hitTest(link, { x: 50, y: 3 }, { tolerance: 4 })).toBe(true);
  });

  it("returns the front-most hit", () => {
    const back = shape({ id: "back", z: "a0" });
    const front = shape({ id: "front", z: "a1" });
    const away = shape({ id: "away", z: "a2", x: 500 });
    expect(topmostHit([front, back, away], { x: 10, y: 10 })?.id).toBe("front");
    expect(topmostHit([back, front], { x: 10, y: 10 })?.id).toBe("front");
    expect(topmostHit([away], { x: 10, y: 10 })).toBeNull();
  });
});
