import { useMemo, type RefObject } from "react";
import * as Y from "yjs";
import { revertAiJob } from "../../api/gen";
import { createHighlighter, type Highlighter } from "./highlight";
import { ArrangeMotion } from "./motion";
import { loadCamera } from "./persist";
import { Scene } from "./scene";
import { createCanvasStore, type CanvasStore } from "./store";
import { AppUndoStack } from "./undo";

/** What the canvas and the Objects panel share for one open board. */
export interface CanvasSession {
  doc: Y.Doc;
  scene: Scene;
  store: CanvasStore;
  undo: AppUndoStack;
  /** The move that shows where an AI job put the objects. */
  motion: ArrangeMotion;
  /** Outlines the objects that an AI job changed. */
  highlight: Highlighter;
  /** The canvas element. The Objects panel moves focus to it after it selects an object. */
  host: RefObject<HTMLElement | null>;
}

const revert = (jobId: string) =>
  revertAiJob({ path: { job_id: jobId }, throwOnError: true });

/** The canvas connects the scene and the undo stack while it shows, so creating a session has no side effects. */
export function createCanvasSession(
  boardId: string,
  doc: Y.Doc = new Y.Doc(),
): CanvasSession {
  return {
    doc,
    scene: new Scene(doc),
    store: createCanvasStore(loadCamera(boardId)),
    undo: new AppUndoStack(doc, revert),
    motion: new ArrangeMotion(),
    highlight: createHighlighter(),
    host: { current: null },
  };
}

export function useCanvasSession(boardId: string, doc?: Y.Doc): CanvasSession {
  return useMemo(() => createCanvasSession(boardId, doc), [boardId, doc]);
}
