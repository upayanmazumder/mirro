import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { debounce, throttleRaf } from "./timing";

describe("debounce", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs once with the last arguments after the input pauses", () => {
    const fn = vi.fn();
    const debounced = debounce(500, fn);
    debounced("a");
    vi.advanceTimersByTime(300);
    debounced("b");
    vi.advanceTimersByTime(499);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("runs a pending call at once on flush and only once", () => {
    const fn = vi.fn();
    const debounced = debounce(500, fn);
    debounced("a");
    debounced.flush();
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("does nothing on flush when no call is pending", () => {
    const fn = vi.fn();
    debounce(500, fn).flush();
    expect(fn).not.toHaveBeenCalled();
  });

  it("drops a pending call on cancel", () => {
    const fn = vi.fn();
    const debounced = debounce(500, fn);
    debounced("a");
    debounced.cancel();
    vi.advanceTimersByTime(1000);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("throttleRaf", () => {
  let frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      frames[id - 1] = () => undefined;
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const tick = () => {
    const due = frames;
    frames = [];
    for (const frame of due) frame(0);
  };

  it("runs once per frame with the latest arguments", () => {
    const fn = vi.fn();
    const throttled = throttleRaf(fn);
    throttled(1);
    throttled(2);
    expect(fn).not.toHaveBeenCalled();
    tick();
    expect(fn).toHaveBeenCalledExactlyOnceWith(2);
    throttled(3);
    tick();
    expect(fn).toHaveBeenLastCalledWith(3);
  });

  it("runs at once on flush and drops the call on cancel", () => {
    const fn = vi.fn();
    const throttled = throttleRaf(fn);
    throttled(1);
    throttled.flush();
    expect(fn).toHaveBeenCalledExactlyOnceWith(1);
    throttled(2);
    throttled.cancel();
    tick();
    throttled.flush();
    expect(fn).toHaveBeenCalledOnce();
  });
});
