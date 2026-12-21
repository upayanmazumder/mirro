import {
  bounds,
  createObject,
  endpointPoint,
  type Endpoint,
  type Point,
  type Rect,
  type ShapeType,
} from "@mirro/board-model";
import { endpointAt } from "./anchors";
import { adoptInto, reparent } from "./commands";
import type { Gesture, Pointer, ToolContext } from "./gesture";
import { HANDLE_PIXELS } from "./overlay";
import { rectBetween } from "./resize";
import { NO_GUIDES, SNAP_PIXELS, snapPoint, type Guides } from "./snapping";

/** The size of a shape placed with a click instead of a drag, in canvas units. */
export const DEFAULT_SIZES: Record<ShapeType, { w: number; h: number }> = {
  sticky: { w: 200, h: 200 },
  rect: { w: 160, h: 100 },
  ellipse: { w: 160, h: 100 },
  text: { w: 240, h: 40 },
  frame: { w: 640, h: 400 },
};

/** A drag shorter than this, in screen pixels, counts as a click. */
const CLICK_PIXELS = 4;

/** Returns the box for a new shape. A click centers the default size on the point. Shift makes a square. */
export function shapeRect(
  type: ShapeType,
  start: Point,
  end: Point,
  square: boolean,
  zoom: number,
): Rect {
  const rect = rectBetween(start, end);
  if (rect.w * zoom < CLICK_PIXELS && rect.h * zoom < CLICK_PIXELS) {
    const size = DEFAULT_SIZES[type];
    return { x: start.x - size.w / 2, y: start.y - size.h / 2, ...size };
  }
  if (!square) return rect;
  const side = Math.max(rect.w, rect.h);
  return {
    x: end.x < start.x ? start.x - side : start.x,
    y: end.y < start.y ? start.y - side : start.y,
    w: side,
    h: side,
  };
}

function snapTo(
  ctx: ToolContext,
  pointer: Pointer,
): { point: Point; guides: Guides } {
  if (pointer.alt) return { point: pointer.point, guides: NO_GUIDES };
  const reach = SNAP_PIXELS / ctx.zoom;
  const near = ctx.scene
    .inRect({
      x: pointer.point.x - 1000 / ctx.zoom,
      y: pointer.point.y - 1000 / ctx.zoom,
      w: 2000 / ctx.zoom,
      h: 2000 / ctx.zoom,
    })
    .filter((object) => object.type !== "connector")
    .map(bounds);
  return snapPoint(pointer.point, near, reach);
}

/** The S, R, O, T, and F tools: drag a box or click for the default size. */
export function startShape(
  ctx: ToolContext,
  type: ShapeType,
  pointer: Pointer,
): Gesture {
  const start = snapTo(ctx, pointer).point;
  const rectFor = (current: Pointer) => {
    const snap = snapTo(ctx, current);
    ctx.overlay.guides = snap.guides;
    return shapeRect(type, start, snap.point, current.shift, ctx.zoom);
  };
  return {
    move: (current) => {
      ctx.overlay.preview = { kind: "shape", type, rect: rectFor(current) };
    },
    end: (current) => {
      const rect = rectFor(current);
      ctx.overlay.preview = null;
      ctx.overlay.guides = NO_GUIDES;
      const id = createObject(
        ctx.doc,
        { type, ...rect },
        { createdBy: ctx.userId },
      );
      if (type === "frame") adoptInto(ctx.doc, ctx.scene, id);
      else reparent(ctx.doc, ctx.scene, [id], new Set([id]));
      ctx.select([id]);
      ctx.setTool("select");
      if (type === "sticky" || type === "text") ctx.edit(id);
    },
    cancel: () => {
      ctx.overlay.preview = null;
      ctx.overlay.guides = NO_GUIDES;
    },
  };
}

/** The C tool: drag from one point or anchor to another. Ends snap to anchors near the pointer. */
export function startConnector(ctx: ToolContext, pointer: Pointer): Gesture {
  const reach = (HANDLE_PIXELS * 2) / ctx.zoom;
  const from = endpointAt(ctx.scene, pointer.point, reach);
  const line = (end: Endpoint) => ({
    from: endpointPoint(from, ctx.scene.get),
    to: endpointPoint(end, ctx.scene.get),
  });
  return {
    move: (current) => {
      ctx.overlay.preview = {
        kind: "line",
        ...line(endpointAt(ctx.scene, current.point, reach)),
      };
    },
    end: (current) => {
      ctx.overlay.preview = null;
      const to = endpointAt(ctx.scene, current.point, reach);
      const { from: a, to: b } = line(to);
      const same =
        from.objectId !== null &&
        from.objectId === to.objectId &&
        from.anchor === to.anchor;
      if (same || Math.hypot(b.x - a.x, b.y - a.y) * ctx.zoom < CLICK_PIXELS)
        return;
      const id = createObject(
        ctx.doc,
        { type: "connector", x: 0, y: 0, w: 0, h: 0, from, to },
        { createdBy: ctx.userId },
      );
      ctx.select([id]);
      ctx.setTool("select");
    },
    cancel: () => {
      ctx.overlay.preview = null;
    },
  };
}
