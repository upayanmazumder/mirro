import type { ShapeObject } from "@mirro/board-model";
import { describe, expect, it } from "vitest";
import { placeText, wrapLines } from "./draw";

const measure = (text: string) => text.length * 10;

function shape(overrides: Partial<ShapeObject>): ShapeObject {
  return {
    id: "a",
    type: "rect",
    x: 0,
    y: 0,
    w: 200,
    h: 100,
    rotation: 0,
    text: "",
    z: "a0",
    parent: null,
    style: {},
    locked: false,
    createdBy: "u",
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe("wrapLines", () => {
  it("breaks words at spaces and keeps line breaks", () => {
    expect(wrapLines(measure, "one two three", 80)).toEqual([
      "one two",
      "three",
    ]);
    expect(wrapLines(measure, "a\nb", 100)).toEqual(["a", "b"]);
    expect(wrapLines(measure, "", 30)).toEqual([""]);
  });

  it("breaks a word wider than the line at character boundaries", () => {
    expect(wrapLines(measure, "enormousword x", 50)).toEqual([
      "enorm",
      "ouswo",
      "rd x",
    ]);
    expect(wrapLines(measure, "ab enormous\ncd", 50)).toEqual([
      "ab",
      "enorm",
      "ous",
      "cd",
    ]);
  });
});

describe("placeText", () => {
  const widest = (object: ShapeObject) =>
    Math.max(
      ...placeText(object, (_font, text) => measure(text)).lines.map((line) =>
        measure(line.text),
      ),
    );

  it("fits ellipse text in the inscribed rectangle minus 6 px each side", () => {
    const text = "word ".repeat(40);
    const limit = 200 * Math.SQRT1_2 - 12;
    expect(widest(shape({ type: "ellipse", text }))).toBeLessThanOrEqual(limit);
    expect(widest(shape({ type: "rect", text }))).toBeGreaterThan(limit);
  });

  it("centers ellipse text in the shape", () => {
    const placed = placeText(
      shape({ type: "ellipse", text: "a", style: { align: "left" } }),
      (_font, text) => measure(text),
    );
    expect(placed.x).toBeCloseTo((200 - (200 * Math.SQRT1_2 - 12)) / 2);
  });
});
