import type { Rect } from "@mirro/board-model";
import { DUPLICATE_OFFSET } from "./commands";
import type { Scene } from "./scene";

/** How many steps to try before giving up. Each step moves the shape by `DUPLICATE_OFFSET`. */
const MAX_STEPS = 50;

/** True when a shape that starts at the point would sit exactly on another shape, so it hides it. */
function taken(scene: Scene, at: { x: number; y: number }): boolean {
  return scene
    .inRect({
      x: at.x - DUPLICATE_OFFSET,
      y: at.y - DUPLICATE_OFFSET,
      w: DUPLICATE_OFFSET * 2,
      h: DUPLICATE_OFFSET * 2,
    })
    .some(
      (object) =>
        object.type !== "frame" &&
        object.type !== "connector" &&
        Math.abs(object.x - at.x) < DUPLICATE_OFFSET &&
        Math.abs(object.y - at.y) < DUPLICATE_OFFSET,
    );
}

/**
 * Moves a new shape right and down by the duplicate offset until it no longer covers another one.
 * Shapes that the keyboard or a menu adds at the middle of the view would otherwise stack on one spot.
 * It stops after a fixed number of steps, so a very full board still gets a position.
 */
export function freeSpot(scene: Scene, rect: Rect): Rect {
  let steps = 0;
  const at = { x: rect.x, y: rect.y };
  while (steps < MAX_STEPS && taken(scene, at)) {
    at.x += DUPLICATE_OFFSET;
    at.y += DUPLICATE_OFFSET;
    steps += 1;
  }
  return { ...rect, ...at };
}
