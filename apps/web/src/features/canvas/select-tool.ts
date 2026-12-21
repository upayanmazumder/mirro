import {
  bounds,
  connectorPath,
  LOCAL_ORIGIN,
  unionBounds,
  updateObject,
  type BoardObject,
  type ConnectorObject,
  type Point,
  type Rect,
  type ShapeObject,
} from "@mirro/board-model";
import { throttleRaf } from "../../lib/timing";
import { endpointAt } from "./anchors";
import { reparent } from "./commands";
import {
  HIT_PIXELS,
  idle,
  type Gesture,
  type Pointer,
  type ToolContext,
} from "./gesture";
import { HANDLE_PIXELS, showsHandles } from "./overlay";
import {
  contains,
  handleAt,
  rectBetween,
  resizeRect,
  type Handle,
} from "./resize";
import { NO_GUIDES, SNAP_PIXELS, snapPoint, snapRect } from "./snapping";

function inflate(rect: Rect, by: number): Rect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    w: rect.w + by * 2,
    h: rect.h + by * 2,
  };
}

/** Boxes near the moving box that a snap can align to. */
function snapTargets(
  ctx: ToolContext,
  box: Rect,
  skip: ReadonlySet<string>,
): Rect[] {
  return ctx.scene
    .inRect(inflate(box, 2000 / ctx.zoom))
    .filter((object) => object.type !== "connector" && !skip.has(object.id))
    .map(bounds);
}

/** The selected objects plus the children of selected frames. */
function movingSet(
  ctx: ToolContext,
  ids: readonly string[],
): Map<string, BoardObject> {
  const moving = new Map(
    ids.flatMap((id) => {
      const object = ctx.scene.get(id);
      return object === undefined ? [] : [[id, object] as const];
    }),
  );
  for (const object of ctx.scene.all())
    if (object.parent !== null && moving.get(object.parent)?.type === "frame")
      moving.set(object.id, object);
  return moving;
}

function moveEnd(end: ConnectorObject["from"], dx: number, dy: number) {
  return end.objectId === null ? { ...end, x: end.x + dx, y: end.y + dy } : end;
}

function moveGesture(
  ctx: ToolContext,
  start: Point,
  ids: readonly string[],
): Gesture {
  const moving = movingSet(ctx, ids);
  const skip = new Set(moving.keys());
  const box = unionBounds([...moving.values()].map(bounds)) ?? {
    ...start,
    w: 0,
    h: 0,
  };
  const targets = snapTargets(ctx, box, skip);
  const write = throttleRaf((dx: number, dy: number) => {
    ctx.doc.transact(() => {
      for (const object of moving.values()) {
        if (object.type === "connector")
          updateObject(ctx.doc, object.id, {
            from: moveEnd(object.from, dx, dy),
            to: moveEnd(object.to, dx, dy),
          });
        else
          updateObject(ctx.doc, object.id, {
            x: object.x + dx,
            y: object.y + dy,
          });
      }
    }, LOCAL_ORIGIN);
  });
  const move = (pointer: Pointer) => {
    let dx = pointer.point.x - start.x;
    let dy = pointer.point.y - start.y;
    ctx.overlay.guides = NO_GUIDES;
    if (!pointer.alt) {
      const snap = snapRect(
        { ...box, x: box.x + dx, y: box.y + dy },
        targets,
        SNAP_PIXELS / ctx.zoom,
      );
      dx += snap.dx;
      dy += snap.dy;
      ctx.overlay.guides = snap.guides;
    }
    write(dx, dy);
  };
  return {
    move,
    end: (pointer) => {
      move(pointer);
      write.flush();
      ctx.overlay.guides = NO_GUIDES;
      reparent(ctx.doc, ctx.scene, ids, skip);
    },
    cancel: () => {
      write.cancel();
      ctx.overlay.guides = NO_GUIDES;
    },
  };
}

function resizeGesture(
  ctx: ToolContext,
  target: ShapeObject,
  handle: Handle,
): Gesture {
  const start: Rect = { x: target.x, y: target.y, w: target.w, h: target.h };
  const targets = snapTargets(ctx, start, new Set([target.id]));
  const write = throttleRaf((rect: Rect) =>
    updateObject(ctx.doc, target.id, rect),
  );
  const move = (pointer: Pointer) => {
    const snap = pointer.alt
      ? { point: pointer.point, guides: NO_GUIDES }
      : snapPoint(pointer.point, targets, SNAP_PIXELS / ctx.zoom);
    ctx.overlay.guides = snap.guides;
    write(resizeRect(start, handle, snap.point, pointer.shift));
  };
  return {
    move,
    end: (pointer) => {
      move(pointer);
      write.flush();
      ctx.overlay.guides = NO_GUIDES;
    },
    cancel: () => {
      write.cancel();
      ctx.overlay.guides = NO_GUIDES;
    },
  };
}

function endGesture(
  ctx: ToolContext,
  connector: ConnectorObject,
  key: "from" | "to",
): Gesture {
  const write = throttleRaf((point: Point) =>
    updateObject(ctx.doc, connector.id, {
      [key]: endpointAt(
        ctx.scene,
        point,
        (HANDLE_PIXELS * 2) / ctx.zoom,
        connector.id,
      ),
    }),
  );
  return {
    move: (pointer) => write(pointer.point),
    end: (pointer) => {
      write(pointer.point);
      write.flush();
    },
    cancel: () => write.cancel(),
  };
}

function marqueeGesture(
  ctx: ToolContext,
  start: Point,
  additive: boolean,
): Gesture {
  const base = additive ? [...ctx.selection] : [];
  return {
    move: (pointer) => {
      ctx.overlay.marquee = rectBetween(start, pointer.point);
    },
    end: (pointer) => {
      const area = rectBetween(start, pointer.point);
      ctx.overlay.marquee = null;
      const inside = ctx.scene
        .inRect(area)
        .filter((object) => contains(area, bounds(object)))
        .map((object) => object.id);
      ctx.select([...new Set([...base, ...inside])]);
    },
    cancel: () => {
      ctx.overlay.marquee = null;
    },
  };
}

/** Picks a handle drag on the single selection, if the pointer is on one. */
function handleGesture(ctx: ToolContext, pointer: Pointer): Gesture | null {
  const [id] = ctx.selection;
  const only =
    ctx.selection.length === 1 && id !== undefined
      ? ctx.scene.get(id)
      : undefined;
  if (!ctx.canEdit || only === undefined || !showsHandles(only)) return null;
  const reach = HANDLE_PIXELS / ctx.zoom;
  if (only.type === "connector") {
    const [from, to] = connectorPath(only, ctx.scene.get);
    const near = (end: Point) =>
      Math.abs(end.x - pointer.point.x) <= reach &&
      Math.abs(end.y - pointer.point.y) <= reach;
    if (near(to)) return endGesture(ctx, only, "to");
    return near(from) ? endGesture(ctx, only, "from") : null;
  }
  const handle = handleAt(only, pointer.point, reach);
  return handle === null ? null : resizeGesture(ctx, only, handle);
}

/** The V tool: click, Shift-click, marquee, move, resize, and connector end drags. */
export function startSelect(ctx: ToolContext, pointer: Pointer): Gesture {
  const handle = handleGesture(ctx, pointer);
  if (handle !== null) return handle;
  const hit = ctx.scene.hitAt(pointer.point, HIT_PIXELS / ctx.zoom);
  if (hit === null) return marqueeGesture(ctx, pointer.point, pointer.shift);
  if (pointer.shift) {
    const has = ctx.selection.includes(hit.id);
    ctx.select(
      has
        ? ctx.selection.filter((id) => id !== hit.id)
        : [...ctx.selection, hit.id],
    );
    return idle;
  }
  const ids = ctx.selection.includes(hit.id) ? [...ctx.selection] : [hit.id];
  ctx.select(ids);
  return ctx.canEdit ? moveGesture(ctx, pointer.point, ids) : idle;
}
