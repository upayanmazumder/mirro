import {
  bounds,
  parseChangeset,
  unionBounds,
  type Point,
  type Rect,
} from "@mirro/board-model";
import { fitRect, viewport, type Camera } from "./camera";
import { animateCamera } from "./motion";
import type { CanvasSession } from "./session";
import type { Scene } from "./scene";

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

function boxesOf(session: CanvasSession, ids: readonly string[]): Rect[] {
  return ids.flatMap((id) => {
    const object = session.scene.get(id);
    return object === undefined ? [] : [bounds(object)];
  });
}

/** True when any of the objects is not fully inside the part of the board that shows. */
export function outsideView(
  session: CanvasSession,
  camera: Camera,
  ids: readonly string[],
): boolean {
  const element = session.host.current;
  if (element === null) return false;
  const view = viewport(camera, element.clientWidth, element.clientHeight);
  return boxesOf(session, ids).some(
    (box) =>
      box.x < view.x ||
      box.y < view.y ||
      box.x + box.w > view.x + view.w ||
      box.y + box.h > view.y + view.h,
  );
}

/** Moves the camera so all of the objects show. */
export function showObjects(
  session: CanvasSession,
  ids: readonly string[],
): void {
  const element = session.host.current;
  const box = unionBounds(boxesOf(session, ids));
  if (element === null || box === null) return;
  animateCamera(
    session.store,
    fitRect(box, element.clientWidth, element.clientHeight),
  );
}

/** How long the result waits for the objects of a job to reach this browser. */
const RESULT_WAIT_MS = 5000;

/**
 * Resolves once every id is in the scene, or after the wait, whichever comes first.
 * The job can finish before its objects arrive over the live connection, and the result counts what is in the scene.
 */
export function waitForObjects(
  scene: Pick<Scene, "get" | "subscribe">,
  ids: readonly string[],
  timeoutMs = RESULT_WAIT_MS,
): Promise<void> {
  const ready = () => ids.every((id) => scene.get(id) !== undefined);
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const unsubscribe = scene.subscribe(() => {
      if (ready()) finish();
    });
    const timer = setTimeout(finish, timeoutMs);
  });
}
