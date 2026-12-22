import { bounds, unionBounds } from "@mirro/board-model";
import { useMemo, type RefObject } from "react";
import * as Y from "yjs";
import { revertAiJob } from "../../api/gen";
import { createHighlighter, type Highlighter } from "./highlight";
import { DEFAULT_CAMERA, fitRect } from "./camera";
import { animateCamera, ArrangeMotion } from "./motion";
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

/** Moves the camera so every object shows, or back to the start on an empty board. */
export function fitBoard({
  host,
  scene,
  store,
}: Pick<CanvasSession, "host" | "scene" | "store">): void {
  const element = host.current;
  if (element === null) return;
  const box = unionBounds(scene.all().map(bounds));
  animateCamera(
    store,
    box === null
      ? DEFAULT_CAMERA
      : fitRect(box, element.clientWidth, element.clientHeight),
  );
}

export function useCanvasSession(boardId: string, doc?: Y.Doc): CanvasSession {
  return useMemo(() => createCanvasSession(boardId, doc), [boardId, doc]);
}
