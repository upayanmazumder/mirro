/** True when the visitor asks the system for less motion. jsdom has no matchMedia, so tests get full motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Plays a Web Animations API animation on an element, unless the visitor asks for less motion.
 * Returns the animation, or null when it did not run.
 */
export function animateIn(
  el: Element | null,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
): Animation | null {
  if (el === null || prefersReducedMotion() || !("animate" in el)) return null;
  return el.animate(keyframes, {
    easing: "cubic-bezier(.2,.8,.2,1)",
    ...options,
  });
}

/** The length of the avatar pop when a person joins the board. */
const POP_MS = 160;

/** A ref callback for an element that pops in from 80% size when it mounts. */
export function popIn(el: Element | null): void {
  animateIn(
    el,
    [
      { opacity: 0, transform: "scale(0.8)" },
      { opacity: 1, transform: "scale(1)" },
    ],
    { duration: POP_MS },
  );
}
