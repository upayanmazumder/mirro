import { describe, expect, it } from "vitest";
import { chipsExtent } from "./chips-layout";

describe("chipsExtent", () => {
  it("is zero without chips or when the chips are hidden by the zoom", () => {
    expect(chipsExtent(0, 200, 1)).toBe(0);
    expect(chipsExtent(3, 200, 0.4)).toBe(0);
  });

  it("covers the offset and one row for chips that fit a line", () => {
    expect(chipsExtent(3, 200, 1)).toBe(4 + 24);
  });

  it("adds a row for each time the chips wrap", () => {
    // Two chips of 48 px and a 4 px gap fit in 100 px, so 5 chips take 3 rows.
    expect(chipsExtent(5, 100, 1)).toBe(4 + 3 * 24 + 2 * 4);
  });

  it("gives a narrow note the same room as a 96 px one", () => {
    expect(chipsExtent(4, 40, 1)).toBe(chipsExtent(4, 96, 1));
  });
});
