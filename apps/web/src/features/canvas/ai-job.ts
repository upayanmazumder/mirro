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

/** A control in a corner of the canvas, such as the minimap or the zoom controls, in pixels from the canvas edges. */
interface Corner {
  left: number;
  top: number;
  /** The width of the strip along the right edge that covers the control. */
  right: number;
  /** The height of the strip along the bottom edge that covers the control. */
  bottom: number;
}

/** What covers the canvas: strips along its edges, and controls in its corners. */
interface Covered {
  edges: Insets;
  corners: Corner[];
}

/**
 * Measures what covers the canvas: the side panel on narrow screens, the banners at the top, the tool dock,
 * the minimap and the zoom controls. On wide screens the panel sits beside the canvas, so it does not cover anything.
 * A hidden map leaves only its small button, so it frees the rest of its space.
 */
function measureCovered(host: HTMLElement): Covered {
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
  const corners = [...host.querySelectorAll("[data-corner-control]")].flatMap(
    (element) => {
      const box = reach(element);
      return box === null
        ? []
        : [
            {
              left: box.left - area.left,
              top: box.top - area.top,
              right: Math.max(0, area.right - box.left),
              bottom: Math.max(0, area.bottom - box.top),
            },
          ];
    },
  );
  return {
    edges: {
      left: 0,
      top: stack === null ? 0 : Math.max(0, stack.bottom - area.top),
      right: panel === null ? 0 : Math.max(0, area.right - panel.left),
      bottom: dock === null ? 0 : Math.max(0, area.bottom - dock.top),
    },
    corners,
  };
}

/**
 * Every way to keep the corner controls clear with edge strips. Each control is cleared by a strip along the right edge
 * or along the bottom edge. A tall result fits better beside the controls, and a wide one fits better above them.
 */
function insetChoices(covered: Covered): Insets[] {
  return covered.corners.reduce<Insets[]>(
    (choices, corner) =>
      choices.flatMap((insets) => [
        { ...insets, right: Math.max(insets.right, corner.right) },
        { ...insets, bottom: Math.max(insets.bottom, corner.bottom) },
      ]),
    [covered.edges],
  );
}

/** The part of the board inside the given insets, in canvas units. */
function insetView(element: HTMLElement, camera: Camera, insets: Insets): Rect {
  const view = viewport(camera, element.clientWidth, element.clientHeight);
  return {
    x: view.x + insets.left / camera.zoom,
    y: view.y + insets.top / camera.zoom,
    w: view.w - (insets.left + insets.right) / camera.zoom,
    h: view.h - (insets.top + insets.bottom) / camera.zoom,
  };
}

/** True when the two boxes share any area. */
function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

/** True when any of the objects is not fully inside the part of the board that shows, or sits under a corner control. */
export function outsideView(
  session: CanvasSession,
  camera: Camera,
  ids: readonly string[],
): boolean {
  const element = session.host.current;
  if (element === null) return false;
  const covered = measureCovered(element);
  const view = insetView(element, camera, covered.edges);
  const corners = covered.corners.map((corner) => ({
    x: camera.x + corner.left / camera.zoom,
    y: camera.y + corner.top / camera.zoom,
    w: corner.right / camera.zoom,
    h: corner.bottom / camera.zoom,
  }));
  return boxesOf(session, ids).some(
    (box) =>
      box.x < view.x ||
      box.y < view.y ||
      box.x + box.w > view.x + view.w ||
      box.y + box.h > view.y + view.h ||
      corners.some((corner) => overlaps(box, corner)),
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
  // Use the choice that shows the result largest. On a tie, keep the larger free area.
  const best = insetChoices(measureCovered(element))
    .map((insets) => {
      const width = element.clientWidth - insets.left - insets.right;
      const height = element.clientHeight - insets.top - insets.bottom;
      return {
        insets,
        area: width * height,
        fit: fitRect(box, width, height, EDGE_MARGIN),
      };
    })
    .reduce((a, b) =>
      b.fit.zoom > a.fit.zoom || (b.fit.zoom === a.fit.zoom && b.area > a.area)
        ? b
        : a,
    );
  // The fit centers the box in a view of the free size. Shifting by the covered edges moves it into place.
  animateCamera(session.store, {
    x: best.fit.x - best.insets.left / best.fit.zoom,
    y: best.fit.y - best.insets.top / best.fit.zoom,
    zoom: best.fit.zoom,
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
