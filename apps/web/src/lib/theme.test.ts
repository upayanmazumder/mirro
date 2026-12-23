import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  onChoice,
  resolvedContrast,
  resolvedTheme,
  setContrast,
  setTheme,
  startTheme,
  themeStore,
} from "./theme";

type ChangeListener = () => void;

/** jsdom has no matchMedia, so each test controls the system theme and contrast. */
function mockSystem(system: { dark?: boolean; more?: boolean }) {
  const queries = new Map<
    string,
    { matches: boolean; listeners: Set<ChangeListener> }
  >([
    [
      "(prefers-color-scheme: dark)",
      { matches: !!system.dark, listeners: new Set() },
    ],
    [
      "(prefers-contrast: more)",
      { matches: !!system.more, listeners: new Set() },
    ],
  ]);
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => {
      const entry = queries.get(query) ?? {
        matches: false,
        listeners: new Set(),
      };
      return {
        get matches() {
          return entry.matches;
        },
        addEventListener: (_: string, listener: ChangeListener) =>
          entry.listeners.add(listener),
        removeEventListener: (_: string, listener: ChangeListener) =>
          entry.listeners.delete(listener),
      };
    }),
  );
  const change = (query: string, matches: boolean) => {
    const entry = queries.get(query);
    if (!entry) return;
    entry.matches = matches;
    for (const listener of entry.listeners) listener();
  };
  return {
    dark: (matches: boolean) => change("(prefers-color-scheme: dark)", matches),
    more: (matches: boolean) => change("(prefers-contrast: more)", matches),
  };
}

/** Writes the keys the way another tab does, then sends the event the browser sends. */
function otherTabWrites(key: string, value: string) {
  localStorage.setItem(key, value);
  window.dispatchEvent(new StorageEvent("storage", { key, newValue: value }));
}

let stop: () => void = () => undefined;

beforeEach(() => {
  localStorage.clear();
  themeStore.setState({ theme: "system", contrast: "system" });
  localStorage.clear();
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("theme", () => {
  it("uses the system theme and contrast until someone chooses", () => {
    mockSystem({ dark: true, more: true });
    stop = startTheme();
    expect(resolvedTheme()).toBe("dark");
    expect(resolvedContrast()).toBe("more");
    expect(document.documentElement.dataset.theme).toBe("system");
    expect(document.documentElement.dataset.contrast).toBe("more");
  });

  it("keeps the choice in the keys that the first paint reads", () => {
    mockSystem({});
    stop = startTheme();
    setTheme("dark");
    setContrast("more");
    expect(localStorage.getItem("mirro.theme")).toBe("dark");
    expect(localStorage.getItem("mirro.contrast")).toBe("more");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.contrast).toBe("more");
    expect(resolvedTheme()).toBe("dark");
  });

  it("stops following the system contrast once the person picks one", () => {
    const system = mockSystem({});
    stop = startTheme();
    system.more(true);
    expect(document.documentElement.dataset.contrast).toBe("more");
    setContrast("normal");
    system.more(true);
    expect(document.documentElement.dataset.contrast).toBe("normal");
    setContrast("system");
    expect(document.documentElement.dataset.contrast).toBe("more");
  });

  it("updates every other tab without saving there again", () => {
    mockSystem({});
    stop = startTheme();
    const saved = vi.fn();
    const stopChoice = onChoice(saved);
    otherTabWrites("mirro.contrast", "more");
    otherTabWrites("mirro.theme", "dark");
    expect(themeStore.getState()).toMatchObject({
      theme: "dark",
      contrast: "more",
    });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.contrast).toBe("more");
    expect(saved).not.toHaveBeenCalled();
    stopChoice();
  });

  it("keeps the active choice when storage refuses to save it", () => {
    mockSystem({});
    stop = startTheme();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    setTheme("dark");
    setContrast("more");
    expect(resolvedTheme()).toBe("dark");
    expect(document.documentElement.dataset.contrast).toBe("more");
  });

  it("treats an unknown stored value as the system choice", () => {
    mockSystem({});
    stop = startTheme();
    otherTabWrites("mirro.theme", "sepia");
    expect(themeStore.getState().theme).toBe("system");
  });

  it("tells subscribers about choices and system changes until they leave", () => {
    const system = mockSystem({});
    stop = startTheme();
    const listener = vi.fn();
    const unsubscribe = themeStore.subscribe(listener);
    setTheme("dark");
    system.dark(true);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    setTheme("light");
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
