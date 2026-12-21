import { describe, expect, it } from "vitest";
import { wrapLines } from "./draw";

const measure = (text: string) => text.length * 10;

describe("wrapLines", () => {
  it("breaks words at the width and keeps line breaks", () => {
    expect(wrapLines(measure, "one two three", 80)).toEqual([
      "one two",
      "three",
    ]);
    expect(wrapLines(measure, "a\nb", 100)).toEqual(["a", "b"]);
    expect(wrapLines(measure, "enormousword x", 30)).toEqual([
      "enormousword",
      "x",
    ]);
    expect(wrapLines(measure, "", 30)).toEqual([""]);
  });
});
