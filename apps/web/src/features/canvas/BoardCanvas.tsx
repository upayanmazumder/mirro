import { bounds, unionBounds } from "@mirro/board-model";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Y from "yjs";
import { useStore } from "zustand";
import { debounce } from "../../lib/timing";
import { DEFAULT_CAMERA, fitRect, zoomAt } from "./camera";
import type { Theme } from "./draw";
import { attachInput } from "./input";
import { ExportMenu } from "./ExportMenu";
import { emptyOverlay } from "./overlay";
import { loadCamera, saveCamera } from "./persist";
import { Renderer } from "./renderer";
import { Scene } from "./scene";
import { createCanvasStore } from "./store";
import { TextEditor } from "./TextEditor";
import { ToolRail } from "./ToolRail";
import { ZoomControls } from "./ZoomControls";

interface BoardCanvasProps {
  boardId: string;
  userId: string;
  canEdit: boolean;
  /** The board name. Exported files take their name from it. */
  name?: string;
  /** The board document. Without it the canvas edits a local document. */
  doc?: Y.Doc;
  /**
   * Renders a DOM layer over the canvas, such as remote cursors and selections.
   * A canvas point (px, py) shows at ((px - x) * zoom, (py - y) * zoom) in the layer.
   */
  layer?: (camera: { x: number; y: number; zoom: number }) => ReactNode;
}

function readTheme(element: HTMLElement): Theme {
  const style = getComputedStyle(element);
  const color = (name: string, fallback: string) =>
    style.getPropertyValue(`--color-${name}`).trim() || fallback;
  return {
    ink: color("ink", "#17212b"),
    paper: color("paper", "#f3f5f7"),
    accent: color("accent", "#3355ff"),
    grid: color("grid", "#dce2e8"),
  };
}

/**
 * The board canvas: a base canvas for objects, an overlay canvas for handles and previews,
 * and a DOM layer for the text editor and any layer that the caller adds.
 */
export function BoardCanvas({
  boardId,
  userId,
  canEdit,
  name = "board",
  doc: shared,
  layer,
}: BoardCanvasProps) {
  const [doc] = useState(() => shared ?? new Y.Doc());
  const [scene] = useState(() => new Scene(doc));
  const [store] = useState(() => createCanvasStore(loadCamera(boardId)));
  const [overlay] = useState(emptyOverlay);
  const host = useRef<HTMLElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const camera = useStore(store, (state) => state.camera);

  useEffect(() => {
    const element = host.current;
    if (element === null || base.current === null || top.current === null)
      return;
    const disconnect = scene.connect();
    const renderer = new Renderer(
      base.current,
      top.current,
      scene,
      () => ({ ...store.getState(), overlay }),
      readTheme(element),
    );
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined)
        renderer.resize(
          entry.contentRect.width,
          entry.contentRect.height,
          devicePixelRatio,
        );
    });
    observer.observe(element);
    const stopScene = scene.subscribe((ids) => renderer.forget(ids));
    const save = debounce(300, saveCamera);
    const stopStore = store.subscribe((state, previous) => {
      if (state.camera !== previous.camera) save(boardId, state.camera);
    });
    const detach = attachInput({
      surface: top.current,
      doc,
      scene,
      store,
      renderer,
      overlay,
      userId,
      canEdit,
    });
    return () => {
      detach();
      stopStore();
      save.flush();
      stopScene();
      observer.disconnect();
      renderer.dispose();
      disconnect();
    };
  }, [boardId, canEdit, doc, overlay, scene, store, userId]);

  const zoomBy = (factor: number) => {
    const { camera, setCamera } = store.getState();
    const element = host.current;
    if (element === null) return;
    const middle = { x: element.clientWidth / 2, y: element.clientHeight / 2 };
    setCamera(zoomAt(camera, middle, camera.zoom * factor));
  };
  const fit = () => {
    const element = host.current;
    if (element === null) return;
    const box = unionBounds(scene.all().map(bounds));
    store
      .getState()
      .setCamera(
        box === null
          ? DEFAULT_CAMERA
          : fitRect(box, element.clientWidth, element.clientHeight),
      );
  };

  return (
    <>
      <ToolRail store={store} canEdit={canEdit} />
      <section
        ref={host}
        aria-label="Canvas"
        className="bg-paper relative min-w-0 flex-1 touch-none overflow-hidden select-none"
      >
        <canvas ref={base} aria-hidden className="absolute inset-0 size-full" />
        <canvas ref={top} aria-hidden className="absolute inset-0 size-full" />
        {layer === undefined ? null : (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            {layer(camera)}
          </div>
        )}
        <TextEditor doc={doc} scene={scene} store={store} />
        <ExportMenu scene={scene} name={name} />
        <ZoomControls zoom={camera.zoom} onZoom={zoomBy} onFit={fit} />
      </section>
    </>
  );
}
