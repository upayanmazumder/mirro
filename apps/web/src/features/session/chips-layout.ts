/**
 * The size of the reaction chips under a sticky note, in screen pixels.
 * ReactionChips draws with these numbers, and the selection toolbar reads them to stay clear of the chips.
 */

/** Chips are too small to read or press below this zoom. */
export const MIN_CHIP_ZOOM = 0.5;
/** The space between the bottom of a note and its chips. */
export const CHIP_OFFSET = 4;
const CHIP_HEIGHT = 24;
const CHIP_GAP = 4;
/** Every chip is at least this wide, so a row holds a predictable number of them. */
const CHIP_MIN_WIDTH = 48;
/** The chips of a narrow note still get this much room. */
const MIN_ROW_WIDTH = 96;

/** The width that the chips of a note wrap at. */
export function chipsWidth(noteWidth: number): number {
  return Math.max(noteWidth, MIN_ROW_WIDTH);
}

/**
 * How far the chips reach below the bottom of a note, or 0 when none show.
 * `noteWidth` is the width of the note on screen.
 */
export function chipsExtent(
  count: number,
  noteWidth: number,
  zoom: number,
): number {
  if (count === 0 || zoom < MIN_CHIP_ZOOM) return 0;
  const perRow = Math.max(
    1,
    Math.floor(
      (chipsWidth(noteWidth) + CHIP_GAP) / (CHIP_MIN_WIDTH + CHIP_GAP),
    ),
  );
  const rows = Math.ceil(count / perRow);
  return CHIP_OFFSET + rows * CHIP_HEIGHT + (rows - 1) * CHIP_GAP;
}
