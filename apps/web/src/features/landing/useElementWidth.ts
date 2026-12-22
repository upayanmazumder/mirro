import { useCallback, useState } from "react";

/** Returns a ref callback and the element's content width in CSS pixels, kept current on resize. */
export function useElementWidth(): [
  (element: HTMLElement | null) => void,
  number,
] {
  const [width, setWidth] = useState(0);
  const ref = useCallback((element: HTMLElement | null) => {
    if (element === null) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry?.contentRect.width ?? 0)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
