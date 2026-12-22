import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  TIMES_UP_MS,
  clock,
  countdown,
  readTimer,
  startTimer,
  stopTimer,
} from "./timer";

describe("the shared timer", () => {
  it("counts down, ends with Time's up for five seconds, then goes away", () => {
    const doc = new Y.Doc();
    startTimer(doc, "user-a", 60_000, 1_000);
    const timer = readTimer(doc);
    expect(countdown(timer, 1_000)).toEqual({
      phase: "running",
      remainingMs: 60_000,
    });
    expect(countdown(timer, 31_000)).toEqual({
      phase: "running",
      remainingMs: 30_000,
    });
    expect(countdown(timer, 61_000)).toEqual({ phase: "done" });
    expect(countdown(timer, 61_000 + TIMES_UP_MS - 1)).toEqual({
      phase: "done",
    });
    expect(countdown(timer, 61_000 + TIMES_UP_MS)).toEqual({ phase: "none" });
  });

  it("never shows more than the full length when a clock runs behind the starter's", () => {
    const doc = new Y.Doc();
    startTimer(doc, "user-a", 60_000, 100_000);
    expect(countdown(readTimer(doc), 40_000)).toEqual({
      phase: "running",
      remainingMs: 60_000,
    });
  });

  it("stops for everyone", () => {
    const doc = new Y.Doc();
    startTimer(doc, "user-a", 60_000);
    stopTimer(doc);
    expect(readTimer(doc)).toBeNull();
    expect(countdown(null, 0)).toEqual({ phase: "none" });
  });

  it("formats the time left, rounding up", () => {
    expect(clock(60_000)).toBe("1:00");
    expect(clock(59_001)).toBe("1:00");
    expect(clock(1)).toBe("0:01");
    expect(clock(0)).toBe("0:00");
    expect(clock(-5)).toBe("0:00");
  });
});
