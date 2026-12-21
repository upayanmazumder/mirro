import { afterEach, describe, expect, it } from "vitest";
import { BOARD_READY_MARK, markBoardReadyAfterPaint } from "./boardReady";

describe("markBoardReadyAfterPaint", () => {
  afterEach(() => performance.clearMarks(BOARD_READY_MARK));

  it("marks after the frame that paints the synced doc", () => {
    const frames: (() => void)[] = [];
    markBoardReadyAfterPaint("b1", (callback) => frames.push(callback));
    frames.shift()?.();
    expect(performance.getEntriesByName(BOARD_READY_MARK)).toHaveLength(0);
    frames.shift()?.();
    const [mark] = performance.getEntriesByName(BOARD_READY_MARK);
    expect((mark as PerformanceMark).detail).toEqual({ boardId: "b1" });
  });
});
