/** True when the visitor asks the system for less motion. jsdom has no matchMedia, so tests get full motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
