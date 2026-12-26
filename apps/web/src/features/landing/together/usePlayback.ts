import { useLayoutEffect, type RefObject } from "react";
import { bindScene } from "./paint";
import { frameAt, STILL_SECONDS } from "./script";

/** Where the loop starts, so the first moving frame already has people at work. */
const START_SECONDS = 1;
/** A tab that was in the background must not make the scene jump when it comes back. */
const MAX_STEP_MS = 100;

/**
 * Plays the scene in the element. It draws a still frame for visitors who ask for less motion.
 * Otherwise it runs only while the scene is on screen and the tab is visible.
 */
export function usePlayback(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = ref.current;
    if (root === null) return;
    const paint = bindScene(root);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let onScreen = false;
    let seconds = START_SECONDS;
    let last = 0;
    let handle = 0;

    const tick = (now: number) => {
      seconds += Math.min(now - last, MAX_STEP_MS) / 1000;
      last = now;
      paint(frameAt(seconds));
      handle = requestAnimationFrame(tick);
    };

    const sync = () => {
      cancelAnimationFrame(handle);
      handle = 0;
      const running = !reduced.matches && onScreen && !document.hidden;
      root.toggleAttribute("data-paused", !running);
      if (reduced.matches) {
        paint(frameAt(STILL_SECONDS));
      } else if (running) {
        last = performance.now();
        handle = requestAnimationFrame(tick);
      }
    };

    root.toggleAttribute("data-paused", true);
    paint(frameAt(reduced.matches ? STILL_SECONDS : START_SECONDS));
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? false;
      sync();
    });
    observer.observe(root);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      cancelAnimationFrame(handle);
      observer.disconnect();
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ref]);
}
