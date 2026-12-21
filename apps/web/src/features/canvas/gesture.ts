import type { Point } from "@mirro/board-model";
import type * as Y from "yjs";
import type { OverlayState } from "./overlay";
import type { Scene } from "./scene";
import type { ToolId } from "./tools";

export interface Pointer {
  point: Point;
  shift: boolean;
  alt: boolean;
}

/** What a tool needs from the canvas. Gestures write the document through board-model only. */
export interface ToolContext {
  doc: Y.Doc;
  scene: Scene;
  userId: string;
  zoom: number;
  canEdit: boolean;
  selection: readonly string[];
  overlay: OverlayState;
  select: (ids: string[]) => void;
  setTool: (tool: ToolId) => void;
  edit: (id: string) => void;
}

/** One pointer drag, from pointerdown to pointerup. */
export interface Gesture {
  move: (pointer: Pointer) => void;
  end: (pointer: Pointer) => void;
  cancel: () => void;
}

/** The hit distance in screen pixels. */
export const HIT_PIXELS = 4;

export const idle: Gesture = {
  move: () => undefined,
  end: () => undefined,
  cancel: () => undefined,
};
