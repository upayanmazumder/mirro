import { createObject, deleteObjects, updateObject } from "@mirro/board-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { ANNOUNCE_MS, summarize, watchRemoteChanges } from "./announcer";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";
const rect = { type: "rect" as const, x: 0, y: 0, w: 10, h: 10 };
const remote = { origin: "remote" };

describe("summarize", () => {
  it("joins the parts in one sentence", () => {
    expect(summarize({ added: 2, changed: 1, removed: 0 })).toBe(
      "Other people added 2 objects and changed 1 object.",
    );
    expect(summarize({ added: 1, changed: 3, removed: 2 })).toBe(
      "Other people added 1 object, changed 3 objects and removed 2 objects.",
    );
    expect(summarize({ added: 0, changed: 0, removed: 0 })).toBe("");
  });
});

describe("watchRemoteChanges", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("announces remote changes at most once per window", () => {
    const doc = new Y.Doc();
    const announce = vi.fn();
    const stop = watchRemoteChanges(doc, announce);
    const id = createObject(doc, rect, { createdBy: USER, ...remote });
    expect(announce).toHaveBeenLastCalledWith("Other people added 1 object.");
    const other = createObject(doc, rect, { createdBy: USER, ...remote });
    updateObject(doc, id, { x: 5 }, remote);
    deleteObjects(doc, [other], remote);
    expect(announce).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(ANNOUNCE_MS);
    expect(announce).toHaveBeenLastCalledWith("Other people changed 1 object.");
    stop();
  });

  it("stays quiet about the first sync, then announces later changes", () => {
    const doc = new Y.Doc();
    const announce = vi.fn();
    let synced = false;
    const stop = watchRemoteChanges(doc, announce, () => synced);
    const server = new Y.Doc();
    createObject(server, rect, { createdBy: USER });
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(server), "server");
    vi.advanceTimersByTime(ANNOUNCE_MS);
    expect(announce).not.toHaveBeenCalled();

    synced = true;
    createObject(server, rect, { createdBy: USER });
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(server), "server");
    vi.advanceTimersByTime(ANNOUNCE_MS);
    expect(announce).toHaveBeenLastCalledWith("Other people added 1 object.");
    stop();
  });

  it("ignores local edits", () => {
    const doc = new Y.Doc();
    const announce = vi.fn();
    const stop = watchRemoteChanges(doc, announce);
    createObject(doc, rect, { createdBy: USER });
    vi.advanceTimersByTime(ANNOUNCE_MS);
    expect(announce).not.toHaveBeenCalled();
    stop();
  });
});
