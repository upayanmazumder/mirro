import { useEffect, useState, type RefObject } from "react";
import type { Box } from "./toolbar-place";

function same(a: Box | null, b: Box | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom
  );
}

/**
 * Follows where the top stack sits in the canvas element, in pixels from its top left corner.
 * It is null while the stack is empty, so the toolbar only steps aside for a banner that shows.
 */
export function useStackBox(
  host: RefObject<HTMLElement | null>,
  stack: RefObject<HTMLElement | null>,
): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    const canvas = host.current;
    const content = stack.current;
    if (canvas === null || content === null) return;
    const measure = () => {
      const origin = canvas.getBoundingClientRect();
      const at = content.getBoundingClientRect();
      const next =
        at.height === 0
          ? null
          : {
              left: at.left - origin.left,
              top: at.top - origin.top,
              right: at.right - origin.left,
              bottom: at.bottom - origin.top,
            };
      setBox((previous) => (same(previous, next) ? previous : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    observer.observe(content);
    return () => observer.disconnect();
  }, [host, stack]);
  return box;
}
