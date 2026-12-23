import { describe, expect, it } from "vitest";
import { colorFor, CURSOR_COLORS } from "./cursorColors";

describe("colorFor", () => {
  it("gives each user one stable color", () => {
    expect(colorFor("u1")).toBe(colorFor("u1"));
    expect(CURSOR_COLORS).toContain(colorFor("u1"));
  });
});
