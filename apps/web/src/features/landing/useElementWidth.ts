import { useCallback, useState } from "react";

/** The content-box width, the same value that a ResizeObserver entry reports. */
function contentWidth(element: HTMLElement): number {
  const style = getComputedStyle(element);
  return Math.floor(
    element.clientWidth -
      (parseFloat(style.paddingLeft) || 0) -
      (parseFloat(style.paddingRight) || 0),
  );
}

/** Returns a ref callback and the element's content width in CSS pixels, kept current on resize. */
export function useElementWidth(): [
  (element: HTMLElement | null) => void,
  number,
] {
  const [width, setWidth] = useState(0);
  const ref = useCallback((element: HTMLElement | null) => {
    if (element === null) return;
    // React runs ref callbacks before the browser paints, so the first frame already has the real width.
    // Waiting for the observer would paint at width 0 and then shift the page.
    setWidth(contentWidth(element));
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry?.contentRect.width ?? 0)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
