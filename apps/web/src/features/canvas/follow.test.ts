import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { followView, viewCamera } from "./follow";
import { attachInput } from "./input";
import type { Renderer } from "./renderer";
import { Scene } from "./scene";
import { createCanvasStore, type CanvasStore } from "./store";
import { AppUndoStack } from "./undo";

const view = { x: 100, y: 50, zoom: 2, w: 800, h: 600 };

describe("viewCamera", () => {
  it("shows the leader's whole area, centered, at any zoom", () => {
    // The leader sees 400 by 300 board units. A canvas of the same size shows them at the same zoom.
    expect(viewCamera(view, 800, 600)).toEqual({ x: 100, y: 50, zoom: 2 });
    // A wider canvas fits the height and shows more on the sides.
    expect(viewCamera(view, 1200, 600)).toEqual({ x: 0, y: 50, zoom: 2 });
  });
});

describe("followView", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("moves the camera and keeps following", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const store = createCanvasStore({ x: 0, y: 0, zoom: 1 });
    store.getState().follow(7);
    followView(store, view, 800, 600);
    expect(store.getState()).toMatchObject({
      camera: { x: 100, y: 50, zoom: 2 },
      following: 7,
    });
  });

  it("stops gliding once this user moves the camera", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (step: FrameRequestCallback) =>
      frames.push(step),
    );
    const store = createCanvasStore({ x: 0, y: 0, zoom: 1 });
    store.getState().follow(7);
    followView(store, view, 800, 600);
    store.getState().setCamera({ x: -40, y: 0, zoom: 1 });
    frames.shift()?.(performance.now() + 1000);
    expect(store.getState()).toMatchObject({
      camera: { x: -40, y: 0, zoom: 1 },
      following: null,
    });
  });
});

describe("local camera input while following", () => {
  let store: CanvasStore;
  let surface: HTMLElement;
  let detach: () => void;

  beforeEach(() => {
    const doc = new Y.Doc();
    store = createCanvasStore({ x: 0, y: 0, zoom: 1 });
    surface = document.createElement("div");
    surface.dataset.canvasKeys = "";
    surface.tabIndex = 0;
    document.body.append(surface);
    const renderer = { invalidate: () => undefined } as unknown as Renderer;
    detach = attachInput({
      surface,
      doc,
      scene: new Scene(doc),
      store,
      renderer,
      overlay: {
        marquee: null,
        preview: null,
        guides: { x: null, y: null, gaps: [] },
      },
      userId: "u1",
      canEdit: true,
      undo: new AppUndoStack(doc, () => Promise.resolve()),
      announce: () => undefined,
    });
    store.getState().follow(3);
  });

  afterEach(() => {
    detach();
    surface.remove();
  });

  it("ends following on a wheel pan or zoom", () => {
    surface.dispatchEvent(
      new WheelEvent("wheel", { deltaY: 40, cancelable: true }),
    );
    expect(store.getState().following).toBeNull();
    store.getState().follow(3);
    surface.dispatchEvent(
      new WheelEvent("wheel", { deltaY: -40, ctrlKey: true, cancelable: true }),
    );
    expect(store.getState().following).toBeNull();
  });

  it("ends following on a key on the canvas, but not on Tab or a modifier", () => {
    for (const key of ["Tab", "Shift"]) {
      surface.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
      expect(store.getState().following).toBe(3);
    }
    surface.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    expect(store.getState().following).toBeNull();
  });

  it("keeps following while the leader's view moves the camera", () => {
    store.getState().followCamera({ x: 5, y: 5, zoom: 2 });
    expect(store.getState().following).toBe(3);
  });
});
