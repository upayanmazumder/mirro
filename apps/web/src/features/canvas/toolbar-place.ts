/** The gap between the selection and the toolbar, in screen pixels. */
export const GAP = 12;
/** The toolbar keeps this far from the canvas edges. */
export const EDGE = 8;

/** A rectangle in screen pixels. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Placement {
  /** The top edge of the selection, in screen pixels. */
  top: number;
  /** The bottom edge of the selection, in screen pixels. */
  bottom: number;
  /** How far the lowest thing that hangs under the selection reaches, such as reaction chips. It is a screen y. */
  reach: number;
  /** The height of the toolbar. */
  height: number;
  /** The left and right edges of the toolbar. Together with `avoid` they tell if the toolbar would cover it. */
  span?: { left: number; right: number };
  /** An area that the toolbar must not cover, such as the banners at the top center. */
  avoid?: Box | null;
}

function covers(
  avoid: Box,
  span: Placement["span"],
  at: number,
  height: number,
) {
  return (
    span !== undefined &&
    span.left < avoid.right &&
    span.right > avoid.left &&
    at < avoid.bottom &&
    at + height > avoid.top
  );
}

/**
 * Where the toolbar sits. It goes above the selection, and flips below when there is no room above
 * or when the spot above would cover the area to avoid.
 * Below, it starts under whatever hangs from the selection, so it never covers reaction chips.
 */
export function toolbarTop({
  top,
  bottom,
  reach,
  height,
  span,
  avoid,
}: Placement): number {
  const above = top - GAP - height;
  if (above >= EDGE && !(avoid && covers(avoid, span, above, height)))
    return above;
  return Math.max(bottom, reach) + GAP;
}
