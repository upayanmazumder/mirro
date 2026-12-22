import {
  bounds,
  unionBounds,
  type BoardObject,
  type Point,
} from "@mirro/board-model";
import type * as Y from "yjs";
import { DUPLICATE_OFFSET, insertCopies } from "./commands";
import type { Scene } from "./scene";

/**
 * Copied objects for this tab, so a copy can paste on another board too.
 * Objects from the scene are plain values, so keeping them keeps a snapshot.
 */
class CanvasClipboard {
  private objects: readonly BoardObject[] = [];
  private pastes = 0;

  get isEmpty(): boolean {
    return this.objects.length === 0;
  }

  /** Returns how many objects it copied. */
  copy(scene: Scene, ids: readonly string[]): number {
    const objects = ids.flatMap((id) => scene.get(id) ?? []);
    if (objects.length === 0) return 0;
    this.objects = objects;
    this.pastes = 0;
    return objects.length;
  }

  /**
   * Adds the copied objects and returns the new ids.
   * Each paste lands one step further down and right, so copies do not hide each other.
   * With a point, the copies start there instead.
   */
  paste(doc: Y.Doc, scene: Scene, userId: string, at?: Point): string[] {
    const box = unionBounds(this.objects.map(bounds));
    if (box === null) return [];
    this.pastes += 1;
    if (at === undefined)
      return insertCopies(
        doc,
        scene,
        this.objects,
        DUPLICATE_OFFSET * this.pastes,
        userId,
      );
    // insertCopies moves both axes by one offset, so a point paste shifts the copies first.
    const moved = this.objects.map((object) =>
      shifted(object, at.x - box.x, at.y - box.y),
    );
    return insertCopies(doc, scene, moved, 0, userId);
  }
}

function shifted(object: BoardObject, dx: number, dy: number): BoardObject {
  if (object.type !== "connector")
    return { ...object, x: object.x + dx, y: object.y + dy };
  return {
    ...object,
    x: object.x + dx,
    y: object.y + dy,
    from: { ...object.from, x: object.from.x + dx, y: object.from.y + dy },
    to: { ...object.to, x: object.to.x + dx, y: object.to.y + dy },
  };
}

export const clipboard = new CanvasClipboard();
