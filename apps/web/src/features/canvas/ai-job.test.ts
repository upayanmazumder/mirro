import { createObject } from "@mirro/board-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { outsideView, showObjects, waitForObjects } from "./ai-job";
import { createCanvasSession } from "./session";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";

function liveSession() {
  const session = createCanvasSession("board-1");
  session.scene.connect();
  const host = document.createElement("div");
  Object.defineProperty(host, "clientWidth", { value: 800 });
  Object.defineProperty(host, "clientHeight", { value: 600 });
  session.host.current = host;
  const add = (x: number, y: number, id: string) =>
    createObject(
      session.doc,
      { type: "sticky", x, y, w: 100, h: 100 },
      { createdBy: USER, id },
    );
  return { session, add };
}

describe("waitForObjects", () => {
  afterEach(() => vi.useRealTimers());

  it("resolves at once when the objects are there", async () => {
    const { session, add } = liveSession();
    const id = add(0, 0, "here");
    await expect(waitForObjects(session.scene, [id])).resolves.toBeUndefined();
    await expect(waitForObjects(session.scene, [])).resolves.toBeUndefined();
  });

  it("waits for objects that arrive late, so the result can count them", async () => {
    const { session } = liveSession();
    const remote = new Y.Doc();
    const ids = ["late-1", "late-2"];
    for (const id of ids)
      createObject(
        remote,
        { type: "sticky", x: 0, y: 0, w: 100, h: 100 },
        { createdBy: USER, id },
      );
    let done = false;
    const waited = waitForObjects(session.scene, ids).then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    Y.applyUpdate(session.doc, Y.encodeStateAsUpdate(remote), "remote");
    await waited;
    expect(ids.map((id) => session.scene.get(id)?.type)).toEqual([
      "sticky",
      "sticky",
    ]);
  });

  it("gives up after the wait and counts what is there", async () => {
    vi.useFakeTimers();
    const { session } = liveSession();
    let done = false;
    const waited = waitForObjects(session.scene, ["never"], 5000).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(4999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await waited;
    expect(done).toBe(true);
  });
});

describe("outsideView and showObjects", () => {
  const camera = { x: 0, y: 0, zoom: 1 };

  it("is false while every object is inside the view", () => {
    const { session, add } = liveSession();
    const ids = [add(10, 10, "a"), add(300, 200, "b")];
    expect(outsideView(session, camera, ids)).toBe(false);
  });

  it("is true when one object is out of view or cut by its edge", () => {
    const { session, add } = liveSession();
    const far = add(5000, 5000, "far");
    const edge = add(750, 100, "edge");
    const inside = add(10, 10, "inside");
    expect(outsideView(session, camera, [inside, far])).toBe(true);
    expect(outsideView(session, camera, [inside, edge])).toBe(true);
    expect(outsideView(session, camera, ["missing"])).toBe(false);
  });

  it("moves the camera so the objects show", async () => {
    vi.useFakeTimers();
    const { session, add } = liveSession();
    const ids = [add(0, 0, "a"), add(5000, 4000, "b")];
    showObjects(session, ids);
    await vi.advanceTimersByTimeAsync(2000);
    const view = session.store.getState().camera;
    expect(outsideView(session, view, ids)).toBe(false);
    vi.useRealTimers();
  });
});
