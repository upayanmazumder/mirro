import { createObject } from "@mirro/board-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Camera } from "./camera";
import { emptyOverlay } from "./overlay";
import { Renderer, type RenderState } from "./renderer";
import { Scene } from "./scene";

const THEME = {
  ink: "#000",
  paper: "#fff",
  surface: "#fff",
  accent: "#f00",
  line: "#ccc",
  dot: "#ddd",
  guide: "#e5487d",
};
const NOTES = 40;

/** A 2D context that records drawImage calls and ignores every other call. */
function fakeContext(counts: { drawImage: number }) {
  const fields: Record<string | symbol, unknown> = {};
  return new Proxy(fields, {
    get(target, name) {
      if (name in target) return target[name];
      if (name === "drawImage") return () => (counts.drawImage += 1);
      if (name === "measureText")
        return (text: string) => ({
          width: text.length * 8,
          actualBoundingBoxAscent: 8,
          actualBoundingBoxDescent: 2,
        });
      return () => undefined;
    },
    set(target, name, value) {
      target[name] = value;
      return true;
    },
  });
}

describe("Renderer", () => {
  const frames: FrameRequestCallback[] = [];
  const counts = { drawImage: 0 };
  let clock = 0;

  beforeEach(() => {
    frames.length = 0;
    counts.drawImage = 0;
    clock = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
      frames.push(callback),
    );
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    // Each clock read costs 1 ms, so each new bitmap uses up 1 ms of the frame budget.
    vi.spyOn(performance, "now").mockImplementation(() => (clock += 1));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => fakeContext(counts) as unknown as CanvasRenderingContext2D,
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function setup() {
    const doc = new Y.Doc();
    for (let index = 0; index < NOTES; index += 1)
      createObject(
        doc,
        {
          type: "sticky",
          x: (index % 8) * 120,
          y: Math.floor(index / 8) * 120,
          w: 100,
          h: 100,
          text: `Note ${index}`,
        },
        // Old notes, so the appear motion that new notes play does not keep a frame scheduled.
        { createdBy: "u", now: 0 },
      );
    const scene = new Scene(doc);
    scene.connect();
    const state: RenderState = {
      camera: { x: 0, y: 0, zoom: 1 },
      selection: [],
      editing: null,
      overlay: emptyOverlay(),
    };
    const base = document.createElement("canvas");
    const top = document.createElement("canvas");
    const created = vi.spyOn(document, "createElement");
    const renderer = new Renderer(base, top, scene, () => state, THEME);
    const runFrame = () => frames.shift()?.(0);
    const runAll = () => {
      for (let frame = 0; frame < 50 && frames.length > 0; frame += 1)
        runFrame();
    };
    const zoom = (camera: Camera) => {
      state.camera = camera;
      renderer.invalidate();
    };
    return { renderer, created, runFrame, runAll, zoom };
  }

  it("spreads new bitmaps over frames and draws old ones scaled meanwhile", () => {
    const { renderer, created, runFrame, runAll, zoom } = setup();
    renderer.resize(1000, 1000, 1);

    runFrame();
    const first = created.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(NOTES);
    expect(frames).toHaveLength(1);
    runAll();
    expect(created).toHaveBeenCalledTimes(NOTES);
    expect(frames).toHaveLength(0);

    // Zooming out needs a smaller bitmap for every note. Each note still shows on the first frame.
    counts.drawImage = 0;
    zoom({ x: 0, y: 0, zoom: 0.4 });
    runFrame();
    expect(counts.drawImage).toBe(NOTES);
    expect(created.mock.calls.length - NOTES).toBeLessThan(NOTES);
    runAll();
    expect(created).toHaveBeenCalledTimes(NOTES * 2);
    expect(frames).toHaveLength(0);
    renderer.dispose();
  });
});
