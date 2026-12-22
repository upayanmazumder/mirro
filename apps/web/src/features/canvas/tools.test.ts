import { createObject, readObjects } from "@mirro/board-model";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  DUPLICATE_OFFSET,
  adoptInto,
  duplicate,
  reparent,
  restack,
} from "./commands";
import {
  DEFAULT_SIZES,
  shapeRect,
  startConnector,
  startShape,
} from "./create-tool";
import type { Pointer, ToolContext } from "./gesture";
import { emptyOverlay } from "./overlay";
import { Scene } from "./scene";
import { startSelect } from "./select-tool";

// Gestures write through throttleRaf, so frames run at once in these tests.
vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
  callback(0);
  return 1;
});

function setup(selection: string[] = []) {
  const doc = new Y.Doc();
  const scene = new Scene(doc);
  scene.connect();
  const state = { selection, tool: "rect", editing: null as string | null };
  const ctx: ToolContext = {
    doc,
    scene,
    userId: "u1",
    zoom: 1,
    canEdit: true,
    get selection() {
      return state.selection;
    },
    overlay: emptyOverlay(),
    select: (ids) => (state.selection = ids),
    setTool: (tool) => (state.tool = tool),
    edit: (id) => (state.editing = id),
  };
  const add = (
    type: "rect" | "frame" | "sticky",
    x: number,
    y: number,
    w = 100,
    h = 100,
  ) => createObject(doc, { type, x, y, w, h }, { createdBy: "u1" });
  return { doc, scene, ctx, state, add };
}

const at = (x: number, y: number, extra: Partial<Pointer> = {}): Pointer => ({
  point: { x, y },
  shift: false,
  alt: false,
  ...extra,
});

function drag(gesture: ReturnType<typeof startSelect>, to: Pointer) {
  gesture.move(to);
  gesture.end(to);
}

describe("select tool", () => {
  it("resizes and duplicates path points without changing the original", () => {
    const { doc, scene, ctx } = setup();
    const id = createObject(
      doc,
      { type: "path", x: 0, y: 0, w: 100, h: 50, points: [0, 0, 100, 50] },
      { createdBy: "u1" },
    );
    ctx.select([id]);
    drag(startSelect(ctx, at(100, 50)), at(200, 100, { alt: true }));
    expect(scene.get(id)).toMatchObject({
      w: 200,
      h: 100,
      points: [0, 0, 200, 100],
    });
    const [copy] = duplicate(doc, scene, [id], "u2");
    expect(copy).toBeDefined();
    expect(scene.get(copy ?? "")).toMatchObject({
      x: 16,
      y: 16,
      points: [0, 0, 200, 100],
      createdBy: "u2",
    });
    expect(scene.get(id)).toMatchObject({ x: 0, y: 0, createdBy: "u1" });
  });

  it("moves the selection and snaps to nearby edges unless Alt is held", () => {
    const { scene, ctx, add } = setup();
    const moving = add("rect", 0, 0);
    add("rect", 300, 0);
    drag(startSelect(ctx, at(50, 50)), at(247, 50));
    expect(ctx.selection).toEqual([moving]);
    expect(scene.get(moving)?.x).toBe(200);
    drag(startSelect(ctx, at(250, 50)), at(253, 50, { alt: true }));
    expect(scene.get(moving)?.x).toBe(203);
  });

  it("toggles with Shift-click and selects with a marquee", () => {
    const { ctx, add } = setup();
    const a = add("rect", 0, 0);
    const b = add("rect", 200, 0);
    startSelect(ctx, at(10, 10)).end(at(10, 10));
    startSelect(ctx, at(210, 10, { shift: true })).end(at(210, 10));
    expect(ctx.selection).toEqual([a, b]);
    startSelect(ctx, at(210, 10, { shift: true })).end(at(210, 10));
    expect(ctx.selection).toEqual([a]);
    const marquee = startSelect(ctx, at(-10, -10));
    marquee.move(at(400, 150));
    expect(ctx.overlay.marquee).toEqual({ x: -10, y: -10, w: 410, h: 160 });
    marquee.end(at(400, 150));
    expect(ctx.selection).toEqual([a, b]);
    expect(ctx.overlay.marquee).toBeNull();
  });

  it("resizes from a handle and keeps the aspect ratio with Shift", () => {
    const { scene, ctx, add } = setup();
    const id = add("rect", 0, 0, 100, 50);
    ctx.select([id]);
    drag(
      startSelect(ctx, at(100, 50)),
      at(400, 60, { shift: true, alt: true }),
    );
    expect(scene.get(id)).toMatchObject({ x: 0, y: 0, w: 400, h: 200 });
  });

  it("moves frame children with the frame and sets the parent on drop", () => {
    const { scene, ctx, add } = setup();
    const frame = add("frame", 0, 0, 400, 400);
    const child = add("rect", 500, 500, 50, 50);
    drag(startSelect(ctx, at(520, 520)), at(120, 120, { alt: true }));
    expect(scene.get(child)?.parent).toBe(frame);
    drag(startSelect(ctx, at(5, 5)), at(15, 25, { alt: true }));
    expect(scene.get(child)).toMatchObject({ x: 110, y: 120 });
  });
});

describe("create tools", () => {
  it("sizes a click with the default size and a Shift drag as a square", () => {
    expect(
      shapeRect("sticky", { x: 0, y: 0 }, { x: 1, y: 1 }, false, 1),
    ).toEqual({
      x: -100,
      y: -100,
      ...DEFAULT_SIZES.sticky,
    });
    expect(
      shapeRect("rect", { x: 0, y: 0 }, { x: -50, y: 20 }, true, 1),
    ).toEqual({
      x: -50,
      y: 0,
      w: 50,
      h: 50,
    });
  });

  it("creates a shape, selects it, and opens the editor for a sticky note", () => {
    const { scene, ctx, state } = setup();
    const gesture = startShape(ctx, "sticky", at(0, 0));
    gesture.move(at(120, 80));
    expect(ctx.overlay.preview?.kind).toBe("shape");
    gesture.end(at(120, 80));
    const [id] = ctx.selection;
    expect(scene.get(id ?? "")).toMatchObject({
      type: "sticky",
      w: 120,
      h: 80,
    });
    expect(state).toMatchObject({ tool: "select", editing: id });
    expect(ctx.overlay.preview).toBeNull();
  });

  it("puts shapes inside a new frame into it", () => {
    const { scene, ctx, add } = setup();
    const inside = add("rect", 50, 50, 20, 20);
    startShape(ctx, "frame", at(0, 0)).end(at(300, 300));
    expect(scene.get(inside)?.parent).toBe(ctx.selection[0]);
  });

  it("snaps connector ends to anchors and skips a zero-length line", () => {
    const { scene, ctx, add } = setup();
    const a = add("rect", 0, 0);
    const b = add("rect", 300, 0);
    startConnector(ctx, at(103, 52)).end(at(303, 48));
    const [id] = ctx.selection;
    const connector = scene.get(id ?? "");
    expect(connector).toMatchObject({
      type: "connector",
      from: { objectId: a, anchor: "right" },
      to: { objectId: b, anchor: "left" },
    });
    const count = scene.all().length;
    startConnector(ctx, at(150, 150)).end(at(151, 150));
    expect(scene.all()).toHaveLength(count);
  });
});

describe("commands", () => {
  it("duplicates on top with an offset and remaps attached ends", () => {
    const { doc, scene, ctx, add } = setup();
    const a = add("rect", 0, 0);
    startConnector(ctx, at(100, 50)).end(at(400, 50));
    const link = ctx.selection[0] ?? "";
    const copies = duplicate(doc, scene, [a, link], "u2");
    expect(copies).toHaveLength(2);
    const copy = scene.get(copies[0] ?? "");
    expect(copy).toMatchObject({ x: DUPLICATE_OFFSET, createdBy: "u2" });
    const linkCopy = scene.get(copies[1] ?? "");
    expect(linkCopy?.type === "connector" && linkCopy.from.objectId).toBe(
      copies[0],
    );
    expect(linkCopy?.type === "connector" && linkCopy.to.x).toBe(
      400 + DUPLICATE_OFFSET,
    );
  });

  it("restacks, reparents, and adopts", () => {
    const { doc, scene, add } = setup();
    const back = add("rect", 0, 0);
    const front = add("rect", 0, 0);
    restack(doc, scene, [back], "up");
    expect(scene.hitAt({ x: 5, y: 5 }, 0)?.id).toBe(back);
    restack(doc, scene, [back], "down");
    expect(scene.hitAt({ x: 5, y: 5 }, 0)?.id).toBe(front);
    restack(doc, scene, [back], "down");
    const frame = add("frame", -50, -50, 300, 300);
    reparent(doc, scene, [back, frame], new Set());
    expect(scene.get(back)?.parent).toBe(frame);
    adoptInto(doc, scene, frame);
    expect(scene.get(front)?.parent).toBe(frame);
    adoptInto(doc, scene, "missing");
    expect(readObjects(doc)).toHaveLength(3);
  });
});
