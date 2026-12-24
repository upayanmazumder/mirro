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

/** The parts of the canvas, in pixels, that other controls cover. */
interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Space around the visible board that a result must not use. */
const EDGE_MARGIN = 24;

/**
 * Measures what covers the canvas: the side panel on narrow screens, the banners at the top, and the tool dock.
 * On wide screens the panel sits beside the canvas, so it does not cover anything.
 */
function coveredInsets(host: HTMLElement): Insets {
  const area = host.getBoundingClientRect();
  const reach = (element: Element | null | undefined) => {
    const box = element?.getBoundingClientRect();
    return box === undefined || (box.width === 0 && box.height === 0)
      ? null
      : box;
  };
  const panel = reach(document.querySelector("aside"));
  const stack = reach(host.querySelector("[data-top-stack]"));
  const dock = reach(host.querySelector('[aria-label="Tools"]'));
  return {
    left: 0,
    top: stack === null ? 0 : Math.max(0, stack.bottom - area.top),
    right: panel === null ? 0 : Math.max(0, area.right - panel.left),
    bottom: dock === null ? 0 : Math.max(0, area.bottom - dock.top),
  };
}

/** The part of the board that a person can see, in canvas units, without the covered parts. */
function freeView(element: HTMLElement, camera: Camera): Rect {
  const view = viewport(camera, element.clientWidth, element.clientHeight);
  const covered = coveredInsets(element);
  return {
    x: view.x + covered.left / camera.zoom,
    y: view.y + covered.top / camera.zoom,
    w: view.w - (covered.left + covered.right) / camera.zoom,
    h: view.h - (covered.top + covered.bottom) / camera.zoom,
  };
}

/** True when any of the objects is not fully inside the part of the board that shows. */
export function outsideView(
  session: CanvasSession,
  camera: Camera,
  ids: readonly string[],
): boolean {
  const element = session.host.current;
  if (element === null) return false;
  const view = freeView(element, camera);
  return boxesOf(session, ids).some(
    (box) =>
      box.x < view.x ||
      box.y < view.y ||
      box.x + box.w > view.x + view.w ||
      box.y + box.h > view.y + view.h,
  );
}

/** Moves the camera so all of the objects show with padding, in the part of the board that nothing covers. */
export function showObjects(
  session: CanvasSession,
  ids: readonly string[],
): void {
  const element = session.host.current;
  const box = unionBounds(boxesOf(session, ids));
  if (element === null || box === null) return;
  const covered = coveredInsets(element);
  const width = element.clientWidth - covered.left - covered.right;
  const height = element.clientHeight - covered.top - covered.bottom;
  const fit = fitRect(box, width, height, EDGE_MARGIN);
  // The fit centers the box in a view of the free size. Shifting by the covered edges moves it into place.
  animateCamera(session.store, {
    x: fit.x - covered.left / fit.zoom,
    y: fit.y - covered.top / fit.zoom,
    zoom: fit.zoom,
  });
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
