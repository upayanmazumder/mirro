import type { Point } from "@mirro/board-model";
import type * as Y from "yjs";
import { isTyping } from "../../lib/keys";
import { panBy, toCanvas, wheelZoomFactor, zoomAt } from "./camera";
import { startConnector, startShape } from "./create-tool";
import {
  HIT_PIXELS,
  idle,
  type Gesture,
  type Pointer,
  type ToolContext,
} from "./gesture";
import { startPen } from "./pen-tool";
import type { OverlayState } from "./overlay";
import type { Renderer } from "./renderer";
import type { Scene } from "./scene";
import { startSelect } from "./select-tool";
import { runShortcut } from "./shortcuts";
import type { CanvasStore } from "./store";
import { createLongPress, pinchCamera } from "./touch";
import type { ToolId } from "./tools";
import type { AppUndoStack } from "./undo";

export interface InputOptions {
  surface: HTMLElement;
  doc: Y.Doc;
  scene: Scene;
  store: CanvasStore;
  renderer: Renderer;
  overlay: OverlayState;
  userId: string;
  canEdit: boolean;
  undo: AppUndoStack;
  announce: (message: string) => void;
  /**
   * Handles a click on a sticky while a vote is on. Alt-click asks to take a vote back.
   * It returns true when it used the click, so the click does not select or drag the note.
   */
  vote?: (id: string, remove: boolean) => boolean;
  /** A finger rested on the canvas. The point is in canvas element pixels. */
  onLongPress?: (at: Point) => void;
}

/** Keys that do nothing on their own, so they keep following someone. */
const QUIET_KEYS: ReadonlySet<string> = new Set([
  "Tab",
  "Shift",
  "Control",
  "Alt",
  "Meta",
]);

/** Pixels per wheel line, for mice that report wheel deltas in lines. */
const LINE_PIXELS = 16;

const CURSORS: Partial<Record<ToolId, string>> = {
  pan: "grab",
  select: "default",
};

function startTool(ctx: ToolContext, tool: ToolId, pointer: Pointer): Gesture {
  if (tool === "select" || !ctx.canEdit) return startSelect(ctx, pointer);
  if (tool === "connector") return startConnector(ctx, pointer);
  if (tool === "pan") return idle;
  if (tool === "pen") return startPen(ctx, pointer);
  return startShape(ctx, tool, pointer);
}

/** Keys go to the canvas when focus is on the page body, or on an element marked data-canvas-keys. */
function inCanvas(target: EventTarget | null): boolean {
  return (
    target === document.body ||
    (target instanceof Element && target.closest("[data-canvas-keys]") !== null)
  );
}

/** Connects pointer, wheel, and keyboard input to the tools. Returns a function that disconnects it. */
export function attachInput(options: InputOptions): () => void {
  const {
    surface,
    doc,
    scene,
    store,
    renderer,
    overlay,
    userId,
    canEdit,
    undo,
    announce,
    vote,
    onLongPress,
  } = options;
  let gesture: Gesture | null = null;
  let panFrom: Point | null = null;
  let spaceHeld = false;
  // Touches in the order they landed. Two of them pinch, and the first finger stays down until all lift.
  const fingers = new Map<number, Point>();
  let pinching = false;
  const longPress = createLongPress((at) => {
    // The press is a menu now, so the drag that it began ends without a change.
    gesture?.cancel();
    gesture = null;
    renderer.invalidate();
    onLongPress?.(at);
  });

  const local = (event: MouseEvent): Point => {
    const box = surface.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const pointer = (event: PointerEvent): Pointer => ({
    point: toCanvas(store.getState().camera, local(event)),
    shift: event.shiftKey,
    alt: event.altKey,
  });
  const context = (): ToolContext => {
    const state = store.getState();
    return {
      doc,
      scene,
      userId,
      canEdit,
      overlay,
      zoom: state.camera.zoom,
      selection: state.selection,
      select: state.select,
      setTool: state.setTool,
      edit: state.edit,
    };
  };

  /** A click on a sticky is a vote when the select tool is active and a vote is on. */
  const votedOn = (event: PointerEvent): boolean => {
    const state = store.getState();
    if (vote === undefined || state.tool !== "select") return false;
    const hit = scene.hitAt(
      pointer(event).point,
      HIT_PIXELS / state.camera.zoom,
    );
    return hit?.type === "sticky" && vote(hit.id, event.altKey);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "touch") {
      fingers.set(event.pointerId, local(event));
      if (fingers.size === 2) {
        gesture?.cancel();
        gesture = null;
        panFrom = null;
        pinching = true;
        longPress.cancel();
        surface.setPointerCapture(event.pointerId);
        renderer.invalidate();
        return;
      }
      if (pinching) return;
    }
    if (gesture !== null || panFrom !== null) return;
    const { tool } = store.getState();
    if (
      event.button === 1 ||
      (event.button === 0 && (tool === "pan" || spaceHeld))
    ) {
      event.preventDefault();
      panFrom = local(event);
    } else if (event.button === 0 && votedOn(event)) {
      event.preventDefault();
      return;
    } else if (event.button === 0) {
      gesture = startTool(context(), tool, pointer(event));
      if (
        onLongPress !== undefined &&
        event.pointerType === "touch" &&
        tool === "select"
      )
        longPress.start(local(event));
    } else return;
    surface.setPointerCapture(event.pointerId);
    renderer.invalidate();
  };
  const onPointerMove = (event: PointerEvent) => {
    if (fingers.has(event.pointerId)) {
      const before = [...fingers.values()];
      const now = local(event);
      fingers.set(event.pointerId, now);
      if (pinching) {
        const after = [...fingers.values()];
        const [a, b] = before;
        const [c, d] = after;
        if (a && b && c && d) {
          const { camera, setCamera } = store.getState();
          setCamera(pinchCamera(camera, [a, b], [c, d]));
        }
        return;
      }
      longPress.move(now);
    }
    if (panFrom !== null) {
      const next = local(event);
      const { camera, setCamera } = store.getState();
      setCamera(panBy(camera, next.x - panFrom.x, next.y - panFrom.y));
      panFrom = next;
    } else if (gesture !== null) {
      gesture.move(pointer(event));
      renderer.invalidate();
    }
  };
  const onPointerUp = (event: PointerEvent) => {
    fingers.delete(event.pointerId);
    if (pinching) {
      if (fingers.size === 0) pinching = false;
      renderer.invalidate();
      return;
    }
    longPress.cancel();
    if (gesture !== null) {
      if (event.type === "pointercancel") gesture.cancel();
      else gesture.end(pointer(event));
    }
    gesture = null;
    panFrom = null;
    renderer.invalidate();
  };
  const onDoubleClick = (event: MouseEvent) => {
    const state = store.getState();
    const hit = scene.hitAt(
      toCanvas(state.camera, local(event)),
      4 / state.camera.zoom,
    );
    if (!canEdit || hit === null || hit.type === "connector" || hit.locked)
      return;
    state.select([hit.id]);
    state.edit(hit.id);
  };
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const unit =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_PIXELS : 1;
    const { camera, setCamera } = store.getState();
    if (event.ctrlKey || event.metaKey)
      setCamera(
        zoomAt(
          camera,
          local(event),
          camera.zoom * wheelZoomFactor(event.deltaY * unit),
        ),
      );
    else setCamera(panBy(camera, -event.deltaX * unit, -event.deltaY * unit));
  };

  const onKey = (event: KeyboardEvent) => {
    if (isTyping(event.target) || event.defaultPrevented) return;
    // A key on the canvas is this user's own input, so it ends following someone. Tab only moves focus.
    if (
      store.getState().following !== null &&
      inCanvas(event.target) &&
      !QUIET_KEYS.has(event.key)
    )
      store.getState().follow(null);
    if (event.key === " " && inCanvas(event.target)) {
      event.preventDefault();
      spaceHeld = true;
      return;
    }
    if (event.key === "Escape") {
      gesture?.cancel();
      gesture = null;
    }
    runShortcut(event, {
      doc,
      scene,
      store,
      userId,
      canEdit,
      undo,
      announce,
      inCanvas: inCanvas(event.target),
      center: toCanvas(store.getState().camera, {
        x: surface.clientWidth / 2,
        y: surface.clientHeight / 2,
      }),
    });
    renderer.invalidate();
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === " ") spaceHeld = false;
  };

  const unsubscribe = store.subscribe((state) => {
    surface.style.cursor = CURSORS[state.tool] ?? "crosshair";
    renderer.invalidate();
  });
  surface.style.cursor = CURSORS[store.getState().tool] ?? "crosshair";
  surface.addEventListener("pointerdown", onPointerDown);
  surface.addEventListener("pointermove", onPointerMove);
  surface.addEventListener("pointerup", onPointerUp);
  surface.addEventListener("pointercancel", onPointerUp);
  surface.addEventListener("dblclick", onDoubleClick);
  surface.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKeyUp);
  return () => {
    gesture?.cancel();
    longPress.cancel();
    unsubscribe();
    surface.removeEventListener("pointerdown", onPointerDown);
    surface.removeEventListener("pointermove", onPointerMove);
    surface.removeEventListener("pointerup", onPointerUp);
    surface.removeEventListener("pointercancel", onPointerUp);
    surface.removeEventListener("dblclick", onDoubleClick);
    surface.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKeyUp);
  };
}
