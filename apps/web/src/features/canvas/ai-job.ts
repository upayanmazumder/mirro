import { parseChangeset, type Point } from "@mirro/board-model";
import type { CanvasSession } from "./session";

/** The middle of the visible part of the board, in canvas units. A new diagram goes there. */
export function visibleCenter(session: CanvasSession): Point {
  const { camera } = session.store.getState();
  const element = session.host.current;
  const width = element?.clientWidth ?? 0;
  const height = element?.clientHeight ?? 0;
  return {
    x: camera.x + width / 2 / camera.zoom,
    y: camera.y + height / 2 / camera.zoom,
  };
}

/** Puts an applied AI job on this user's undo stack and shows where it moved the objects. */
export function applyAiJob(
  session: CanvasSession,
  jobId: string,
  changeset: unknown,
): void {
  session.undo.pushAi(jobId);
  const parsed = parseChangeset(changeset);
  if (parsed !== null && "updated" in parsed)
    session.motion.play(parsed.updated);
}
