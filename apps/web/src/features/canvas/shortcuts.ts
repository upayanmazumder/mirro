import { createObject, type Point, type ShapeType } from "@mirro/board-model";
import type * as Y from "yjs";
import { clipboard } from "./clipboard";
import {
  adoptInto,
  deleteUnlocked,
  duplicate,
  lockedMessage,
  nudge,
  reparent,
  restack,
} from "./commands";
import { shapeRect } from "./create-tool";
import { freeSpot } from "./free-spot";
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

/**
 * Adds a shape of its default size centered on the point, selects it, and opens its text.
 * The keyboard and the context menu create shapes this way.
 * A point that comes from a click keeps its spot. With `stepAside` the point is only a default,
 * such as the middle of the view, so the shape moves clear of any shape already there.
 */
export function placeShape(
  ctx: Pick<ShortcutContext, "doc" | "scene" | "store" | "userId">,
  type: ShapeType,
  point: Point,
  stepAside = false,
): void {
  const state = ctx.store.getState();
  const placed = shapeRect(type, point, point, false, state.camera.zoom);
  const rect = stepAside ? freeSpot(ctx.scene, placed) : placed;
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
}

/**
 * Enter with a shape tool places the shape at the middle of the view, so the keyboard can create.
 * A shape tool is only active right after its key, so it wins over editing the current selection.
 */
function place(event: KeyboardEvent, ctx: ShortcutContext): boolean {
  const state = ctx.store.getState();
  if (event.key !== "Enter" || !ctx.canEdit || !SHAPE_TOOLS.has(state.tool))
    return false;
  placeShape(ctx, state.tool as ShapeType, ctx.center, true);
  return true;
}

/** Deletes the selection, keeps the locked objects selected, and says how many stayed. */
export function deleteSelection(
  ctx: Pick<ShortcutContext, "doc" | "scene" | "store" | "announce">,
): void {
  const state = ctx.store.getState();
  const locked = deleteUnlocked(ctx.doc, ctx.scene, state.selection);
  state.select(locked);
  if (locked.length > 0) ctx.announce(lockedMessage(locked.length));
}

/** Pastes the copied objects and selects the copies. */
export function pasteCopies(
  ctx: Pick<ShortcutContext, "doc" | "scene" | "store" | "userId">,
  at?: Point,
): void {
  const ids = clipboard.paste(ctx.doc, ctx.scene, ctx.userId, at);
  if (ids.length > 0) ctx.store.getState().select(ids);
}

/**
 * Ctrl or Cmd with A selects every object, with C copies the selection, and with V pastes.
 * Without a selection C keeps its browser meaning. Text fields never reach here, so A still selects their text.
 */
function clipboardKeys(event: KeyboardEvent, ctx: ShortcutContext): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey)
    return false;
  const key = event.key.toLowerCase();
  if (key === "a") {
    ctx.store.getState().select(ctx.scene.all().map((object) => object.id));
    return true;
  }
  if (key === "c")
    return clipboard.copy(ctx.scene, ctx.store.getState().selection) > 0;
  if (key !== "v" || !ctx.canEdit || clipboard.isEmpty) return false;
  pasteCopies(ctx);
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
    deleteSelection(ctx);
  } else if (event.key === "[" || event.key === "]") {
    restack(ctx.doc, ctx.scene, selection, event.key === "]" ? "up" : "down");
  } else if (event.key === "Enter" && selection.length === 1) {
    const [id] = selection;
    if (id !== undefined && ctx.scene.get(id)?.locked !== true) state.edit(id);
  } else return false;
  return true;
}

/**
 * Runs the canvas keyboard shortcuts: undo and redo, tools, copy and paste, arrow moves, delete,
 * duplicate, z order, edit, and Escape.
 */
export function runShortcut(event: KeyboardEvent, ctx: ShortcutContext): void {
  if (history(event, ctx)) {
    event.preventDefault();
    return;
  }
  if (!ctx.inCanvas) return;
  if (clipboardKeys(event, ctx) || place(event, ctx) || edits(event, ctx)) {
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
