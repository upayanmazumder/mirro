import type { Rect } from "@mirro/board-model";
import { prefersReducedMotion } from "../../lib/motion";
import { toScreen, type Camera } from "./camera";

/** How long the outline stays on the objects that an AI job changed. */
const HIGHLIGHT_MS = 6000;
/** One ripple of the outline. It ripples twice, then holds. */
const PULSE_MS = 600;
const PULSES = 2;
/** The outline fades out over the end of its time. */
const FADE_MS = 600;
/** Room between an object and its outline, in screen pixels. */
const GAP = 4;

export interface Highlight {
  ids: ReadonlySet<string>;
  /** performance.now() times. */
  start: number;
  until: number;
}

type HighlightListener = (ids: readonly string[], until: number) => void;

/**
 * Asks the open canvas to outline objects. The route shows the result of an AI job with it,
 * and the canvas passes each request to its renderer.
 */
export interface Highlighter {
  show(ids: readonly string[], now?: number): void;
  /** Returns a function that stops the calls. */
  subscribe(listener: HighlightListener): () => void;
}

export function createHighlighter(): Highlighter {
  const listeners = new Set<HighlightListener>();
  return {
    show(ids, now = performance.now()) {
      for (const listener of listeners) listener(ids, now + HIGHLIGHT_MS);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function outline(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  box: Rect,
  gap: number,
): void {
  const start = toScreen(camera, box);
  ctx.beginPath();
  ctx.roundRect(
    start.x - gap,
    start.y - gap,
    box.w * camera.zoom + gap * 2,
    box.h * camera.zoom + gap * 2,
    6,
  );
  ctx.stroke();
}

/**
 * Paints a 2 px accent outline around each highlighted object in screen space.
 * Returns how many ms until the next paint is due: 0 for the next frame while it moves,
 * more while it holds still, or null once it is over.
 */
export function paintHighlight(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  highlight: Highlight,
  now: number,
  place: (id: string) => Rect | null,
  color: string,
): number | null {
  if (now >= highlight.until) return null;
  const still = prefersReducedMotion();
  const elapsed = now - highlight.start;
  const left = highlight.until - now;
  const fade = still ? 1 : Math.min(1, left / FADE_MS);
  const rippling = !still && elapsed < PULSE_MS * PULSES;
  const ripple = (elapsed % PULSE_MS) / PULSE_MS;
  ctx.save();
  ctx.strokeStyle = color;
  for (const id of highlight.ids) {
    const box = place(id);
    if (box === null) continue;
    ctx.globalAlpha = fade;
    ctx.lineWidth = 2;
    outline(ctx, camera, box, GAP);
    if (rippling) {
      ctx.globalAlpha = fade * (1 - ripple) * 0.6;
      outline(ctx, camera, box, GAP + ripple * 10);
    }
  }
  ctx.restore();
  if (rippling || left <= FADE_MS) return still ? left : 0;
  return left - FADE_MS;
}
