import { createObject, type ObjectInput } from "@mirro/board-model";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { align, distribute } from "./align";
import { clipboard } from "./clipboard";
import {
  DUPLICATE_OFFSET,
  deleteUnlocked,
  lockedMessage,
  setLocked,
  setStyle,
  toBack,
  toFront,
} from "./commands";
import type { ToolContext } from "./gesture";
import { emptyOverlay } from "./overlay";
import { Scene } from "./scene";
import { startSelect } from "./select-tool";
import { AppUndoStack } from "./undo";

// Gestures write through throttleRaf, so frames run at once in these tests.
vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
  callback(0);
  return 1;
});

const USER = "u1";

function setup() {
  const doc = new Y.Doc();
  const scene = new Scene(doc);
  scene.connect();
  const add = (input: Partial<ObjectInput> & { x: number; y: number }) =>
    createObject(
      doc,
      { type: "sticky", w: 100, h: 100, ...input },
      { createdBy: USER },
    );
  const box = (id: string) => {
    const object = scene.get(id);
    return object === undefined
      ? null
      : { x: object.x, y: object.y, w: object.w, h: object.h };
  };
  return { doc, scene, add, box };
}

describe("align", () => {
  it("lines up each edge and middle with the box around the selection", () => {
    const { doc, scene, add, box } = setup();
    const a = add({ x: 0, y: 0 });
    const b = add({ x: 300, y: 50, w: 200, h: 200 });
    const ids = [a, b];
    align(doc, scene, ids, "top");
    expect([box(a)?.y, box(b)?.y]).toEqual([0, 0]);
    align(doc, scene, ids, "right");
    expect([box(a)?.x, box(b)?.x]).toEqual([400, 300]);
    align(doc, scene, ids, "left");
    expect([box(a)?.x, box(b)?.x]).toEqual([300, 300]);
    align(doc, scene, ids, "hcenter");
    expect([box(a)?.x, box(b)?.x]).toEqual([350, 300]);
    align(doc, scene, ids, "bottom");
    expect([box(a)?.y, box(b)?.y]).toEqual([100, 0]);
    align(doc, scene, ids, "vcenter");
    expect([box(a)?.y, box(b)?.y]).toEqual([50, 0]);
  });

  it("keeps locked objects in place and moves frame children with their frame", () => {
    const { doc, scene, add, box } = setup();
    const frame = add({ type: "frame", x: 0, y: 200, w: 300, h: 300 });
    const child = add({ x: 20, y: 220, parent: frame });
    const locked = add({ x: 500, y: 0, locked: true });
    align(doc, scene, [frame, locked], "top");
    expect(box(locked)?.y).toBe(0);
    expect(box(frame)?.y).toBe(0);
    expect(box(child)?.y).toBe(20);
    expect(scene.get(child)?.parent).toBe(frame);
  });
});

describe("distribute", () => {
  it("makes the gaps between three or more boxes equal", () => {
    const { doc, scene, add, box } = setup();
    const a = add({ x: 0, y: 0 });
    const b = add({ x: 120, y: 0, w: 50 });
    const c = add({ x: 500, y: 0 });
    const d = add({ x: 250, y: 0 });
    distribute(doc, scene, [a, b, c, d], "x");
    // The span is 600 and the boxes fill 350, so each of the 3 gaps is 250 / 3.
    const gap = 250 / 3;
    expect(box(a)?.x).toBe(0);
    expect(box(b)?.x).toBeCloseTo(100 + gap);
    expect(box(d)?.x).toBeCloseTo(150 + gap * 2);
    expect(box(c)?.x).toBe(500);
  });

  it("leaves two objects alone", () => {
    const { doc, scene, add, box } = setup();
    const a = add({ x: 0, y: 0 });
    const b = add({ x: 0, y: 400 });
    distribute(doc, scene, [a, b], "y");
    expect([box(a)?.y, box(b)?.y]).toEqual([0, 400]);
  });
});

describe("style and lock commands", () => {
  it("sets style fields and skips locked objects", () => {
    const { doc, scene, add } = setup();
    const a = add({ x: 0, y: 0, style: { align: "left" } });
    const b = add({ x: 200, y: 0, locked: true });
    setStyle(doc, [a, b], { fill: "#B6E8C8" });
    expect(scene.get(a)?.style).toEqual({ align: "left", fill: "#B6E8C8" });
    expect(scene.get(b)?.style).toEqual({});
    setLocked(doc, [a, b], false);
    expect([scene.get(a)?.locked, scene.get(b)?.locked]).toEqual([
      false,
      false,
    ]);
  });

  it("brings objects to the front or back and keeps their order", () => {
    const { doc, scene, add } = setup();
    const [a, b, c, d] = [0, 1, 2, 3].map((x) => add({ x: x * 200, y: 0 }));
    const order = () =>
      scene
        .all()
        .sort((left, right) => (left.z < right.z ? -1 : 1))
        .map((object) => object.id);
    toFront(doc, scene, [a ?? "", b ?? ""]);
    expect(order()).toEqual([c, d, a, b]);
    toBack(doc, scene, [d ?? "", b ?? ""]);
    expect(order()).toEqual([d, b, c, a]);
  });

  it("deletes unlocked objects and reports the locked ones", () => {
    const { doc, scene, add } = setup();
    const free = add({ x: 0, y: 0 });
    const locked = add({ x: 200, y: 0, locked: true });
    expect(deleteUnlocked(doc, scene, [free, locked])).toEqual([locked]);
    expect(scene.get(free)).toBeUndefined();
    expect(lockedMessage(1)).toBe("1 locked object was not deleted.");
    expect(lockedMessage(3)).toBe("3 locked objects were not deleted.");
  });
});

describe("select tool and locks", () => {
  it("does not move or resize a locked object", () => {
    const { doc, scene, add, box } = setup();
    const locked = add({ x: 0, y: 0, locked: true });
    const free = add({ x: 200, y: 0 });
    let selection = [locked];
    const ctx: ToolContext = {
      doc,
      scene,
      userId: USER,
      zoom: 1,
      canEdit: true,
      get selection() {
        return selection;
      },
      overlay: emptyOverlay(),
      select: (ids) => (selection = ids),
      setTool: () => undefined,
      edit: () => undefined,
    };
    const pointer = (x: number, y: number) => ({
      point: { x, y },
      shift: false,
      alt: true,
    });
    const resize = startSelect(ctx, pointer(100, 100));
    resize.move(pointer(160, 160));
    resize.end(pointer(160, 160));
    expect(box(locked)).toEqual({ x: 0, y: 0, w: 100, h: 100 });

    selection = [locked, free];
    const move = startSelect(ctx, pointer(50, 50));
    move.move(pointer(90, 70));
    move.end(pointer(90, 70));
    expect(box(locked)).toEqual({ x: 0, y: 0, w: 100, h: 100 });
    expect(box(free)).toEqual({ x: 240, y: 20, w: 100, h: 100 });
  });
});

describe("clipboard", () => {
  it("pastes new ids, moves each paste further, and attaches connectors to the copies", () => {
    const { doc, scene, add } = setup();
    const a = add({ x: 0, y: 0 });
    const b = add({ x: 300, y: 0 });
    const outside = add({ x: 0, y: 400 });
    const link = add({
      type: "connector",
      x: 0,
      y: 0,
      from: { objectId: a, anchor: "right", x: 0, y: 0 },
      to: { objectId: b, anchor: "left", x: 0, y: 0 },
    });
    const loose = add({
      type: "connector",
      x: 0,
      y: 0,
      from: { objectId: a, anchor: "bottom", x: 0, y: 0 },
      to: { objectId: outside, anchor: "top", x: 0, y: 0 },
    });
    expect(clipboard.copy(scene, [a, b, link, loose])).toBe(4);
    const first = clipboard.paste(doc, scene, USER);
    const second = clipboard.paste(doc, scene, USER);
    expect(new Set([...first, ...second]).size).toBe(8);
    for (const id of first) expect([a, b, link, loose]).not.toContain(id);
    const copies = first.flatMap((id) => scene.get(id) ?? []);
    const shapes = copies.filter((object) => object.type === "sticky");
    expect(shapes.map((object) => object.x).sort((l, r) => l - r)).toEqual([
      DUPLICATE_OFFSET,
      300 + DUPLICATE_OFFSET,
    ]);
    const twice = second.flatMap((id) => scene.get(id) ?? []);
    expect(
      twice.filter((object) => object.type === "sticky").map((o) => o.y),
    ).toEqual([DUPLICATE_OFFSET * 2, DUPLICATE_OFFSET * 2]);
    const connectors = copies.flatMap((object) =>
      object.type === "connector" ? [object] : [],
    );
    const shapeIds = shapes.map((object) => object.id);
    const copiedLink = connectors.find(
      (object) => object.to.objectId !== outside,
    );
    expect(shapeIds).toContain(copiedLink?.from.objectId);
    expect(shapeIds).toContain(copiedLink?.to.objectId);
    const copiedLoose = connectors.find(
      (object) => object.to.objectId === outside,
    );
    expect(shapeIds).toContain(copiedLoose?.from.objectId);
  });

  it("turns an end into a free end when its target left the board", () => {
    const { doc, scene, add } = setup();
    const a = add({ x: 0, y: 0 });
    const gone = add({ x: 300, y: 0 });
    const link = add({
      type: "connector",
      x: 0,
      y: 0,
      from: { objectId: a, anchor: "right", x: 0, y: 0 },
      to: { objectId: gone, anchor: "left", x: 300, y: 50 },
    });
    clipboard.copy(scene, [link]);
    deleteUnlocked(doc, scene, [a, gone]);
    const [copy] = clipboard.paste(doc, scene, USER);
    const pasted = copy === undefined ? undefined : scene.get(copy);
    expect(pasted?.type === "connector" && pasted.to.objectId).toBeNull();
    expect(pasted?.type === "connector" && pasted.from.objectId).toBeNull();
  });
});

describe("undo", () => {
  it("undoes one align, with its frame changes, in one step", async () => {
    const { doc, scene, add, box } = setup();
    const frame = add({ type: "frame", x: 0, y: 0, w: 400, h: 400 });
    const a = add({ x: 20, y: 20, parent: frame });
    const b = add({ x: 200, y: 300 });
    // The stack starts after the setup, so only the align enters it.
    const stack = new AppUndoStack(doc, () => Promise.resolve());
    stack.connect();
    align(doc, scene, [a, b], "top");
    expect(box(b)?.y).toBe(20);
    expect(scene.get(b)?.parent).toBe(frame);
    await stack.undo();
    expect(box(a)).toEqual({ x: 20, y: 20, w: 100, h: 100 });
    expect(box(b)).toEqual({ x: 200, y: 300, w: 100, h: 100 });
    expect(scene.get(b)?.parent).toBeNull();
    expect(stack.canUndo()).toBe(false);
  });
});
