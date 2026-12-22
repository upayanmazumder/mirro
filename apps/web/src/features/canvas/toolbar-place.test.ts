import { describe, expect, it } from "vitest";
import { GAP, toolbarTop } from "./toolbar-place";

describe("toolbarTop", () => {
  it("sits above the selection when there is room", () => {
    expect(toolbarTop({ top: 200, bottom: 300, reach: 300, height: 44 })).toBe(
      200 - GAP - 44,
    );
  });

  it("flips below the selection near the top edge", () => {
    expect(toolbarTop({ top: 30, bottom: 130, reach: 130, height: 44 })).toBe(
      130 + GAP,
    );
  });

  it("flips below the reaction chips, so the chips stay visible", () => {
    // A row of chips hangs 28 px under the selection.
    expect(toolbarTop({ top: 30, bottom: 130, reach: 158, height: 44 })).toBe(
      158 + GAP,
    );
  });

  it("ignores the chips while it stays above", () => {
    expect(toolbarTop({ top: 200, bottom: 300, reach: 400, height: 44 })).toBe(
      200 - GAP - 44,
    );
  });
});
