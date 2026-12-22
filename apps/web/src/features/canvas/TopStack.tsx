import type { ReactNode, RefObject } from "react";

interface TopStackProps {
  /** The element that holds the banners. The selection toolbar reads its box to stay clear. */
  contentRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

/**
 * The one place for banners at the top center of the canvas: voting, the timer, following, and Mo's result.
 * They stack in a column with a gap, so they never overlap. The overlay fills the canvas, so a child such as
 * the frame around the canvas while following can fill it too. On a narrow canvas the stack starts below the
 * export button.
 */
export function TopStack({ contentRef, children }: TopStackProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-start justify-center px-3 pt-3 @max-3xl:pt-16 @3xl:px-32">
      <div
        ref={contentRef}
        data-top-stack
        className="flex w-max max-w-full flex-col items-center gap-2"
      >
        {children}
      </div>
    </div>
  );
}
