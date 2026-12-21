export const BOARD_READY_MARK = "mirro:board-ready";

/**
 * Marks the first full paint after a board first syncs.
 * The first frame callback runs before the paint that shows the synced doc. The second runs after that paint.
 */
export function markBoardReadyAfterPaint(
  boardId: string,
  frame: (callback: () => void) => void = requestAnimationFrame,
): void {
  frame(() =>
    frame(() => {
      performance.mark(BOARD_READY_MARK, { detail: { boardId } });
    }),
  );
}
