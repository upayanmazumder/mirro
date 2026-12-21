import type { Camera } from "./camera";
import type { CanvasStore } from "./store";

/** The length of a camera move from the zoom buttons, Fit, and the Objects panel. */
const CAMERA_MS = 200;

function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** The camera part of the way from `from` to `to`, with ease-out timing. */
export function interpolate(from: Camera, to: Camera, t: number): Camera {
  const eased = 1 - (1 - Math.min(Math.max(t, 0), 1)) ** 3;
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
