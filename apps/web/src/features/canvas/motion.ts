import type { FieldChange, Point } from "@mirro/board-model";
import { prefersReducedMotion } from "../../lib/motion";
import type { Camera } from "./camera";
import type { CanvasStore } from "./store";

/** The length of a camera move from the zoom buttons, Fit, and the Objects panel. */
const CAMERA_MS = 200;

/** The length of the move when an AI job arranges objects. */
export const ARRANGE_MS = 450;

/** How long a new object takes to appear. */
export const APPEAR_MS = 200;

/** The scale a new object starts from. */
const APPEAR_SCALE = 0.96;

/**
 * How far along the appear motion an object is: 0 just created, 1 done.
 * Old objects, objects with a creation time in the future (a clock that runs fast), and reduced motion give 1.
 */
export function appearProgress(createdAt: number, now: number): number {
  const age = now - createdAt;
  if (age < 0 || age >= APPEAR_MS || prefersReducedMotion()) return 1;
  return easeOut(age / APPEAR_MS);
}

/** The scale for an appear progress. */
export function appearScale(progress: number): number {
  return APPEAR_SCALE + (1 - APPEAR_SCALE) * progress;
}

/** Cubic ease-out: fast at the start, slow at the end. */
function easeOut(t: number): number {
  return 1 - (1 - Math.min(Math.max(t, 0), 1)) ** 3;
}

/** The camera part of the way from `from` to `to`, with ease-out timing. */
export function interpolate(from: Camera, to: Camera, t: number): Camera {
  const eased = easeOut(t);
  const at = (a: number, b: number) => a + (b - a) * eased;
  return {
    x: at(from.x, to.x),
    y: at(from.y, to.y),
    zoom: at(from.zoom, to.zoom),
  };
}

const running = new WeakMap<CanvasStore, () => void>();

/**
 * Moves the camera to `target`. It jumps when the user asks for reduced motion.
 * Another camera change, such as a pan by the user, stops the animation.
 */
export function animateCamera(store: CanvasStore, target: Camera): void {
  running.get(store)?.();
  const { camera: from, setCamera } = store.getState();
  if (prefersReducedMotion()) {
    setCamera(target);
    return;
  }
  const start = performance.now();
  let last = from;
  let frame = requestAnimationFrame(function step(now) {
    if (store.getState().camera !== last) return;
    const t = (now - start) / CAMERA_MS;
    last = t >= 1 ? target : interpolate(from, target, t);
    setCamera(last);
    if (t < 1) frame = requestAnimationFrame(step);
    else running.delete(store);
  });
  running.set(store, () => cancelAnimationFrame(frame));
}

/**
 * Moves the objects of an applied AI job from their old places to their new places, once.
 * The doc already holds the new places. The renderer draws each object at an offset that shrinks to zero.
 */
export class ArrangeMotion {
  private offsets = new Map<string, Point>();
  private start = 0;
  private readonly listeners = new Set<() => void>();

  /** Starts the move for the x and y changes. It does nothing when the user asks for reduced motion. */
  play(changes: readonly FieldChange[], now = performance.now()): void {
    if (prefersReducedMotion()) return;
    const offsets = new Map<string, Point>();
    for (const change of changes) {
      if (change.field !== "x" && change.field !== "y") continue;
      if (typeof change.before !== "number" || typeof change.after !== "number")
        continue;
      const offset = offsets.get(change.id) ?? { x: 0, y: 0 };
      offset[change.field] = change.before - change.after;
      offsets.set(change.id, offset);
    }
    if (offsets.size === 0) return;
    this.offsets = offsets;
    this.start = now;
    for (const listener of this.listeners) listener();
  }

  /** Ends the move after ARRANGE_MS. Returns true while the move runs, so the renderer paints again. */
  advance(now: number): boolean {
    if (this.offsets.size > 0 && now - this.start >= ARRANGE_MS)
      this.offsets.clear();
    return this.offsets.size > 0;
  }

  /** The offset of the object at `now`, or null when it does not move. */
  offset(id: string, now: number): Point | null {
    const offset = this.offsets.get(id);
    if (offset === undefined) return null;
    const left = 1 - easeOut((now - this.start) / ARRANGE_MS);
    return { x: offset.x * left, y: offset.y * left };
  }

  /** Calls the listener when a move starts. Returns a function that stops the calls. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
