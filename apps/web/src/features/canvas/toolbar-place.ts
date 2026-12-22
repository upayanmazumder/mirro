/** The gap between the selection and the toolbar, in screen pixels. */
export const GAP = 12;
/** The toolbar keeps this far from the canvas edges. */
export const EDGE = 8;

interface Placement {
  /** The top edge of the selection, in screen pixels. */
  top: number;
  /** The bottom edge of the selection, in screen pixels. */
  bottom: number;
  /** How far the lowest thing that hangs under the selection reaches, such as reaction chips. It is a screen y. */
  reach: number;
  /** The height of the toolbar. */
  height: number;
}

/**
 * Where the toolbar sits. It goes above the selection, and flips below when there is no room above.
 * Below, it starts under whatever hangs from the selection, so it never covers reaction chips.
 */
export function toolbarTop({ top, bottom, reach, height }: Placement): number {
  if (top - GAP - height >= EDGE) return top - GAP - height;
  return Math.max(bottom, reach) + GAP;
}
