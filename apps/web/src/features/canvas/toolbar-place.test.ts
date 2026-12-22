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

  it("flips below when the spot above would cover the banners", () => {
    const placement = {
      top: 120,
      bottom: 320,
      reach: 320,
      height: 44,
      span: { left: 300, right: 700 } as const,
    };
    const banners = { left: 380, top: 12, right: 620, bottom: 100 };
    expect(toolbarTop({ ...placement, avoid: banners })).toBe(320 + GAP);
    expect(toolbarTop({ ...placement, avoid: null })).toBe(120 - GAP - 44);
  });

  it("stays above when the banners are to the side of it", () => {
    const placement = { top: 120, bottom: 320, reach: 320, height: 44 };
    const banners = { left: 380, top: 12, right: 620, bottom: 100 };
    expect(
      toolbarTop({
        ...placement,
        span: { left: 20, right: 300 },
        avoid: banners,
      }),
    ).toBe(120 - GAP - 44);
  });
});
