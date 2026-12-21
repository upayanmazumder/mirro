import { deleteObjects } from "@mirro/board-model";
import type * as Y from "yjs";
import { duplicate, restack } from "./commands";
import type { Scene } from "./scene";
import type { CanvasStore } from "./store";
import { toolForKey } from "./tools";

export interface ShortcutContext {
  doc: Y.Doc;
  scene: Scene;
  store: CanvasStore;
  userId: string;
  canEdit: boolean;
}

function edits(event: KeyboardEvent, ctx: ShortcutContext): boolean {
  const state = ctx.store.getState();
  const { selection } = state;
  if (!ctx.canEdit || selection.length === 0) return false;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
    state.select(duplicate(ctx.doc, ctx.scene, selection, ctx.userId));
  } else if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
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

/** Runs the canvas keyboard shortcuts: tools, delete, duplicate, z order, edit, and Escape. */
export function runShortcut(event: KeyboardEvent, ctx: ShortcutContext): void {
  if (edits(event, ctx)) {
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
