import { MAX_PATH_POINTS, hitTest, type PathObject } from "@mirro/board-model";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { Pointer, ToolContext } from "./gesture";
import { emptyOverlay } from "./overlay";
import {
  MAX_STROKE_POINTS,
  capPoints,
  simplify,
  startPen,
  strokePoints,
} from "./pen-tool";
import { Scene } from "./scene";
import { AppUndoStack, CAPTURE_TIMEOUT } from "./undo";

const at = (x: number, y: number): Pointer => ({
  point: { x, y },
  shift: false,
  alt: false,
});

function setup(zoom = 1) {
  const doc = new Y.Doc();
  const scene = new Scene(doc);
  scene.connect();
  const ctx: ToolContext = {
    doc,
    scene,
    userId: "u1",
    zoom,
    canEdit: true,
    selection: [],
    overlay: emptyOverlay(),
    select: () => undefined,
    setTool: () => undefined,
    edit: () => undefined,
  };
  return { doc, scene, ctx };
}

const paths = (scene: Scene) =>
  scene.all().filter((object): object is PathObject => object.type === "path");

describe("simplify", () => {
  it("keeps both ends and drops points on the line", () => {
    const line = Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: 0 }));
    expect(simplify(line, 1.5)).toEqual([
      { x: 0, y: 0 },
      { x: 190, y: 0 },
    ]);
  });

  it("keeps a corner that sticks out further than epsilon", () => {
    const corner = [
      { x: 0, y: 0 },
      { x: 50, y: 40 },
      { x: 100, y: 0 },
    ];
    expect(simplify(corner, 1.5)).toHaveLength(3);
    expect(simplify(corner, 50)).toHaveLength(2);
  });

  it("caps a stroke at the point limit and keeps both ends", () => {
    const zigzag = Array.from({ length: 5000 }, (_, i) => ({
      x: i,
      y: i % 2 === 0 ? 0 : 20,
    }));
    const capped = strokePoints(zigzag, 1);
    expect(capped).toHaveLength(MAX_STROKE_POINTS);
    expect(MAX_STROKE_POINTS * 2).toBeLessThanOrEqual(MAX_PATH_POINTS);
    expect(capped[0]).toEqual(zigzag[0]);
    expect(capped.at(-1)).toEqual(zigzag.at(-1));
    expect(capPoints(zigzag.slice(0, 5), 10)).toHaveLength(5);
  });
});

describe("pen gesture", () => {
  it("creates one path with points relative to its box", () => {
    const { scene, ctx } = setup();
    const gesture = startPen(ctx, at(100, 200));
    gesture.move(at(101, 200));
    expect(ctx.overlay.preview?.kind).toBe("path");
    gesture.move(at(140, 260));
    gesture.end(at(180, 200));
    expect(ctx.overlay.preview).toBeNull();
    const [path] = paths(scene);
    expect(path).toMatchObject({ x: 100, y: 200, w: 80, h: 60 });
    expect(path?.points).toEqual([0, 0, 40, 60, 80, 0]);
  });

  it("turns a tap into a dot", () => {
    const { scene, ctx } = setup();
    startPen(ctx, at(10, 10)).end(at(10, 10));
    expect(paths(scene)[0]?.points).toEqual([0, 0, 0, 0]);
  });

  it("makes no path when cancelled", () => {
    const { scene, ctx } = setup();
    const gesture = startPen(ctx, at(0, 0));
    gesture.move(at(50, 50));
    gesture.cancel();
    expect(paths(scene)).toHaveLength(0);
    expect(ctx.overlay.preview).toBeNull();
  });

  it("is removed by one undo", async () => {
    const { doc, scene, ctx } = setup();
    const stack = new AppUndoStack(doc, () => Promise.resolve());
    stack.connect();
    const gesture = startPen(ctx, at(0, 0));
    for (let i = 1; i <= 30; i++) gesture.move(at(i * 6, (i % 3) * 30));
    gesture.end(at(200, 0));
    expect(paths(scene)).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, CAPTURE_TIMEOUT + 20));
    await stack.undo();
    expect(paths(scene)).toHaveLength(0);
  });
});

describe("path hit testing", () => {
  it("hits near the stroke and misses far from it", () => {
    const { scene, ctx } = setup();
    startPen(ctx, at(0, 0)).end(at(100, 0));
    const [path] = paths(scene);
    if (path === undefined) throw new Error("no path");
    // The box is flat, so only the stroke itself and its reach count.
    expect(hitTest(path, { x: 50, y: 1 }, { tolerance: 4 })).toBe(true);
    expect(hitTest(path, { x: 50, y: 30 }, { tolerance: 4 })).toBe(false);
    expect(hitTest(path, { x: 130, y: 0 }, { tolerance: 4 })).toBe(false);
    expect(scene.hitAt({ x: 50, y: 2 }, 4)?.id).toBe(path.id);
    expect(scene.hitAt({ x: 50, y: 30 }, 4)).toBeNull();
  });

  it("does not hit the empty middle of a loop", () => {
    const { scene, ctx } = setup();
    const gesture = startPen(ctx, at(0, 0));
    for (const [x, y] of [
      [100, 0],
      [100, 100],
      [0, 100],
    ] as const)
      gesture.move(at(x, y));
    gesture.end(at(0, 0));
    const [path] = paths(scene);
    if (path === undefined) throw new Error("no path");
    expect(hitTest(path, { x: 50, y: 50 }, { tolerance: 4 })).toBe(false);
    expect(hitTest(path, { x: 100, y: 50 }, { tolerance: 4 })).toBe(true);
  });
});
