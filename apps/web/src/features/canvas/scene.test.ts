import { createObject, deleteObjects, updateObject } from "@mirro/board-model";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { Scene } from "./scene";

function board() {
  const doc = new Y.Doc();
  const add = (type: "rect" | "frame" | "ellipse", x: number, y: number) =>
    createObject(doc, { type, x, y, w: 100, h: 100 }, { createdBy: "u" });
  return { doc, add };
}

describe("Scene", () => {
  it("indexes objects and returns the visible ones in z order", () => {
    const { doc, add } = board();
    const back = add("rect", 0, 0);
    const front = add("rect", 50, 50);
    add("rect", 1000, 1000);
    const scene = new Scene(doc);
    const disconnect = scene.connect();
    expect(
      scene.inRect({ x: 0, y: 0, w: 200, h: 200 }).map((o) => o.id),
    ).toEqual([back, front]);
    disconnect();
  });

  it("follows Y events for adds, moves, and deletes", () => {
    const { doc, add } = board();
    const scene = new Scene(doc);
    const disconnect = scene.connect();
    const listener = vi.fn();
    scene.subscribe(listener);
    const id = add("rect", 0, 0);
    expect(scene.get(id)?.x).toBe(0);
    expect(listener).toHaveBeenLastCalledWith(new Set([id]));
    expect(scene.version()).toBe(1);
    updateObject(doc, id, { x: 500 });
    expect(scene.inRect({ x: 0, y: 0, w: 100, h: 100 })).toEqual([]);
    expect(scene.inRect({ x: 550, y: 50, w: 1, h: 1 })[0]?.id).toBe(id);
    deleteObjects(doc, [id]);
    expect(scene.get(id)).toBeUndefined();
    expect(scene.all()).toEqual([]);
    disconnect();
  });

  it("hits the front-most object and a frame only where nothing else is", () => {
    const { doc, add } = board();
    const rect = add("rect", 0, 0);
    const ellipse = add("ellipse", 50, 50);
    const frame = add("frame", 0, 0);
    const scene = new Scene(doc);
    const disconnect = scene.connect();
    expect(scene.hitAt({ x: 100, y: 100 }, 0)?.id).toBe(ellipse);
    expect(scene.hitAt({ x: 10, y: 10 }, 0)?.id).toBe(rect);
    expect(scene.hitAt({ x: 52, y: 52 }, 0)?.id).toBe(rect);
    updateObject(doc, frame, { w: 400, h: 400 });
    expect(scene.hitAt({ x: 300, y: 300 }, 0)?.id).toBe(frame);
    expect(scene.hitAt({ x: 900, y: 900 }, 4)).toBeNull();
    expect(scene.inRect({ x: 0, y: 0, w: 10, h: 10 })[0]?.id).toBe(frame);
    disconnect();
  });
});
