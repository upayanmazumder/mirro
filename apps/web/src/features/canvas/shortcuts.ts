import {
  createObject,
  deleteObjects,
  type Point,
  type ShapeType,
} from "@mirro/board-model";
import type * as Y from "yjs";
import { adoptInto, duplicate, nudge, reparent, restack } from "./commands";
import { shapeRect } from "./create-tool";
import type { Scene } from "./scene";
import type { CanvasStore } from "./store";
import { toolForKey } from "./tools";
import type { AppUndoStack } from "./undo";

export interface ShortcutContext {
  doc: Y.Doc;
  scene: Scene;
  store: CanvasStore;
  userId: string;
  canEdit: boolean;
  undo: AppUndoStack;
  announce: (message: string) => void;
  /** True when focus is on the page body, the canvas, or the tool rail. Other controls keep their own keys. */
  inCanvas: boolean;
  /** The middle of the visible canvas, in canvas units. Enter places a new shape there. */
  center: Point;
}

const SHAPE_TOOLS: ReadonlySet<string> = new Set<ShapeType>([
  "sticky",
  "rect",
  "ellipse",
  "text",
  "frame",
]);

/** Enter with a shape tool and no selection places the shape at the middle of the view, so the keyboard can create. */
function place(event: KeyboardEvent, ctx: ShortcutContext): boolean {
  const state = ctx.store.getState();
  if (
    event.key !== "Enter" ||
    !ctx.canEdit ||
    state.selection.length > 0 ||
    !SHAPE_TOOLS.has(state.tool)
  )
    return false;
  const type = state.tool as ShapeType;
  const rect = shapeRect(
    type,
    ctx.center,
    ctx.center,
    false,
    state.camera.zoom,
  );
  const id = createObject(
    ctx.doc,
    { type, ...rect },
    { createdBy: ctx.userId },
  );
  if (type === "frame") adoptInto(ctx.doc, ctx.scene, id);
  else reparent(ctx.doc, ctx.scene, [id], new Set([id]));
  state.select([id]);
  state.setTool("select");
  if (type === "sticky" || type === "text") state.edit(id);
  return true;
}

/** Arrow keys move the selection this far in canvas units. With Shift, they move 1 unit. */
export const NUDGE_STEP = 8;

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function history(event: KeyboardEvent, ctx: ShortcutContext): boolean {
  if (
    !(event.ctrlKey || event.metaKey) ||
    event.altKey ||
    event.key.toLowerCase() !== "z"
  )
    return false;
  if (ctx.canEdit) stepHistory(ctx, event.shiftKey ? "redo" : "undo");
  return true;
}

/**
 * Undoes or redoes one step for the shortcut and the dock buttons.
 * Then it drops the selected and edited objects that the step removed.
 */
export function stepHistory(
  ctx: Pick<ShortcutContext, "scene" | "store" | "undo" | "announce">,
  direction: "undo" | "redo",
): void {
  const keep = () => {
    const state = ctx.store.getState();
    state.select(state.selection.filter((id) => ctx.scene.get(id)));
    if (state.editing !== null && !ctx.scene.get(state.editing))
      state.edit(null);
  };
  if (direction === "redo") ctx.undo.redo();
  else
    ctx.undo
      .undo()
      .then(keep, () =>
        ctx.announce("Mirro could not undo the AI change. Try again."),
      );
  keep();
}

function edits(event: KeyboardEvent, ctx: ShortcutContext): boolean {
  const state = ctx.store.getState();
  const { selection } = state;
  if (!ctx.canEdit || selection.length === 0) return false;
  const arrow = ARROWS[event.key];
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
    state.select(duplicate(ctx.doc, ctx.scene, selection, ctx.userId));
  } else if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  } else if (arrow !== undefined) {
    const step = event.shiftKey ? 1 : NUDGE_STEP;
    nudge(ctx.doc, ctx.scene, selection, arrow[0] * step, arrow[1] * step);
  } else if (event.key === "Delete" || event.key === "Backspace") {
    deleteObjects(ctx.doc, selection);
    state.select([]);
  } else if (event.key === "[" || event.key === "]") {
    restack(ctx.doc, ctx.scene, selection, event.key === "]" ? "up" : "down");
  } else if (event.key === "Enter" && selection.length === 1) {
    state.edit(selection[0] ?? null);
  } else return false;
  return true;
}

/**
 * Runs the canvas keyboard shortcuts: undo and redo, tools, arrow moves, delete, duplicate,
 * z order, edit, and Escape.
 */
export function runShortcut(event: KeyboardEvent, ctx: ShortcutContext): void {
  if (history(event, ctx)) {
    event.preventDefault();
    return;
  }
  if (!ctx.inCanvas) return;
  if (edits(event, ctx) || place(event, ctx)) {
    event.preventDefault();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const state = ctx.store.getState();
  if (event.key === "Escape") {
    state.select([]);
    state.setTool("select");
    return;
  }
  const tool = toolForKey(event.key, ctx.canEdit);
  if (tool !== null) state.setTool(tool);
}
