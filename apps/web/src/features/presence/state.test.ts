import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import {
  createLocalPresence,
  PRESENCE_INTERVAL_MS,
  VIEW_INTERVAL_MS,
} from "./localPresence";
import { colorFor, parsePresence } from "./state";

const user = { id: "u1", name: "Asha", color: "#2F5FD0" };

describe("parsePresence", () => {
  it("keeps a valid state and drops bad fields", () => {
    expect(
      parsePresence({
        user,
        cursor: { x: 1, y: Number.NaN },
        selection: ["a", 3, "b"],
      }),
    ).toEqual({ user, cursor: null, selection: ["a", "b"] });
  });

  it("keeps a valid view and drops a view with bad numbers", () => {
    const view = { x: -10, y: 4, zoom: 1.5, w: 800, h: 600 };
    expect(parsePresence({ user, view: { ...view, extra: 1 } })?.view).toEqual(
      view,
    );
    for (const bad of [
      { ...view, zoom: 0 },
      { ...view, w: -1 },
      { ...view, x: "1" },
      { ...view, h: Number.POSITIVE_INFINITY },
      { ...view, x: 1e20 },
      "view",
    ])
      expect(parsePresence({ user, view: bad })).not.toHaveProperty("view");
  });

  it("rejects a state without a valid user", () => {
    expect(parsePresence(null)).toBeNull();
    expect(parsePresence({ user: { ...user, color: "red" } })).toBeNull();
    expect(parsePresence({ user: { id: "u1" } })).toBeNull();
  });
});

describe("colorFor", () => {
  it("gives each user one stable color", () => {
    expect(colorFor("u1")).toBe(colorFor("u1"));
    expect(colorFor("u1")).toMatch(/^#[0-9A-F]{6}$/);
  });
});

describe("createLocalPresence", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("publishes the user at once and cursor moves at 30 Hz at most", () => {
    const awareness = new Awareness(new Y.Doc());
    const changes = vi.fn();
    awareness.on("change", changes);
    const presence = createLocalPresence(awareness, user);
    presence.start();
    expect(awareness.getLocalState()).toEqual({
      user,
      cursor: null,
      selection: [],
    });
    changes.mockClear();

    for (let x = 1; x <= 10; x += 1) presence.setCursor({ x, y: 0 });
    expect(changes).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(PRESENCE_INTERVAL_MS);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(awareness.getLocalState()).toMatchObject({
      cursor: { x: 10, y: 0 },
    });

    presence.setSelection(["a"]);
    vi.advanceTimersByTime(PRESENCE_INTERVAL_MS);
    expect(awareness.getLocalState()).toMatchObject({ selection: ["a"] });

    presence.stop();
    expect(awareness.getLocalState()).toBeNull();
    awareness.destroy();
  });

  it("publishes the view at 10 Hz at most", () => {
    const awareness = new Awareness(new Y.Doc());
    const presence = createLocalPresence(awareness, user);
    presence.start();
    const view = (x: number) => ({ x, y: 0, zoom: 1, w: 800, h: 600 });

    // A cursor move just before keeps the cursor throttle busy. The view still goes out at once.
    presence.setCursor({ x: 1, y: 1 });
    presence.setView(view(1));
    expect(awareness.getLocalState()).toMatchObject({ view: view(1) });
    for (let x = 2; x <= 5; x += 1) presence.setView(view(x));
    vi.advanceTimersByTime(VIEW_INTERVAL_MS - 1);
    expect(awareness.getLocalState()).toMatchObject({ view: view(1) });
    vi.advanceTimersByTime(1);
    expect(awareness.getLocalState()).toMatchObject({ view: view(5) });
    presence.stop();
    awareness.destroy();
  });
});
