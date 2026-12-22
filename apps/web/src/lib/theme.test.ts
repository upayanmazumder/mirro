import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getContrast,
  getTheme,
  resolvedTheme,
  setContrast,
  setTheme,
  subscribeTheme,
} from "./theme";

type ChangeListener = () => void;

/** jsdom has no matchMedia, so each test controls the system theme. */
function mockSystem(dark: boolean) {
  const listeners = new Set<ChangeListener>();
  const media = {
    matches: dark,
    addEventListener: (_: string, listener: ChangeListener) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: ChangeListener) =>
      listeners.delete(listener),
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
  return {
    change(next: boolean) {
      media.matches = next;
      for (const listener of listeners) listener();
    },
    listeners,
  };
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.contrast;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("theme", () => {
  it("uses the system theme until someone chooses one", () => {
    mockSystem(true);
    expect(getTheme()).toBe("system");
    expect(resolvedTheme()).toBe("dark");
  });

  it("keeps the choice across page loads and marks the page", () => {
    mockSystem(false);
    setTheme("dark");
    expect(localStorage.getItem("mirro.theme")).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(getTheme()).toBe("dark");
    expect(resolvedTheme()).toBe("dark");
  });

  it("follows the system again after the system choice", () => {
    mockSystem(false);
    setTheme("dark");
    setTheme("system");
    expect(document.documentElement.dataset.theme).toBe("system");
    expect(resolvedTheme()).toBe("light");
  });

  it("keeps the active choice when storage refuses to save it", () => {
    mockSystem(false);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    setTheme("dark");
    setContrast("more");
    expect(getTheme()).toBe("dark");
    expect(resolvedTheme()).toBe("dark");
    expect(getContrast()).toBe("more");
  });

  it("treats an unknown stored value as the system choice", () => {
    mockSystem(false);
    localStorage.setItem("mirro.theme", "sepia");
    expect(getTheme()).toBe("system");
  });

  it("keeps the contrast choice apart from the theme", () => {
    mockSystem(false);
    expect(getContrast()).toBe("normal");
    setContrast("more");
    setTheme("light");
    expect(getContrast()).toBe("more");
    expect(document.documentElement.dataset.contrast).toBe("more");
    setContrast("normal");
    expect(localStorage.getItem("mirro.contrast")).toBe("normal");
    expect(getContrast()).toBe("normal");
  });

  it("tells subscribers about choices and system changes until they leave", () => {
    const system = mockSystem(false);
    const listener = vi.fn();
    const stop = subscribeTheme(listener);
    setTheme("dark");
    setContrast("more");
    system.change(true);
    expect(listener).toHaveBeenCalledTimes(3);
    stop();
    setTheme("light");
    system.change(false);
    expect(listener).toHaveBeenCalledTimes(3);
    expect(system.listeners.size).toBe(0);
  });
});
