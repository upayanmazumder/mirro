import {
  bounds,
  compareZ,
  objectsMap,
  readObject,
  topmostHit,
  type BoardObject,
  type ObjectMap,
  type Point,
  type Rect,
} from "@mirro/board-model";
import RBush from "rbush";
import type * as Y from "yjs";

interface Entry {
  id: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Frames stay behind other objects, so their children always show. Then z decides. */
export function drawOrder(a: BoardObject, b: BoardObject): number {
  const frames = Number(b.type === "frame") - Number(a.type === "frame");
  return frames === 0 ? compareZ(a, b) : frames;
}

function entryOf(object: BoardObject): Entry {
  const box = bounds(object);
  return {
    id: object.id,
    minX: box.x,
    minY: box.y,
    maxX: box.x + box.w,
    maxY: box.y + box.h,
  };
}

/**
 * Mirrors the board objects from the Y.Doc and keeps an rbush index of their boxes.
 * Y events mark only the changed objects, so a remote edit does not rebuild the index.
 */
export class Scene {
  private readonly objects = new Map<string, BoardObject>();
  private readonly entries = new Map<string, Entry>();
  private readonly tree = new RBush<Entry>();
  private readonly listeners = new Set<(ids: ReadonlySet<string>) => void>();
  private readonly map: Y.Map<ObjectMap>;
  private readonly observer = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
    const ids = new Set<string>();
    for (const event of events) {
      if (event.target === this.map)
        for (const key of event.changes.keys.keys()) ids.add(key);
      else if (typeof event.path[0] === "string") ids.add(event.path[0]);
    }
    for (const id of ids) this.refresh(id);
    this.changes += 1;
    for (const listener of this.listeners) listener(ids);
  };

  private changes = 0;

  constructor(doc: Y.Doc) {
    this.map = objectsMap(doc);
  }

  /** Loads every object and follows later changes. The returned function stops following. */
  connect(): () => void {
    for (const id of this.map.keys()) this.refresh(id);
    this.map.observeDeep(this.observer);
    // A document that synced before the canvas showed already has objects. Readers such as the Objects panel must see them.
    if (this.objects.size > 0) {
      this.changes += 1;
      const ids = new Set(this.objects.keys());
      for (const listener of this.listeners) listener(ids);
    }
    return () => this.map.unobserveDeep(this.observer);
  }

  /** Counts changes, so React can read the scene through useSyncExternalStore. */
  readonly version = (): number => this.changes;

  readonly get = (id: string): BoardObject | undefined => this.objects.get(id);

  all(): BoardObject[] {
    return [...this.objects.values()];
  }

  private listed: readonly BoardObject[] = [];
  private listedAt = -1;

  /**
   * Every object, as a list that changes identity only when the scene changes.
   * React reads it through useSyncExternalStore. The React Compiler memoizes on that identity, so a reader
   * that calls `all()` during render would keep a stale list.
   */
  readonly snapshot = (): readonly BoardObject[] => {
    if (this.listedAt !== this.changes) {
      this.listed = this.all();
      this.listedAt = this.changes;
    }
    return this.listed;
  };

  readonly subscribe = (
    listener: (ids: ReadonlySet<string>) => void,
  ): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Returns the objects whose boxes touch the rectangle, in draw order. */
  inRect(rect: Rect): BoardObject[] {
    return this.tree
      .search({
        minX: rect.x,
        minY: rect.y,
        maxX: rect.x + rect.w,
        maxY: rect.y + rect.h,
      })
      .flatMap((entry) => this.objects.get(entry.id) ?? [])
      .sort(drawOrder);
  }

  /** Returns the front-most object under the point. A frame counts only where no other object is. */
  hitAt(point: Point, tolerance: number): BoardObject | null {
    const near = this.inRect({
      x: point.x - tolerance,
      y: point.y - tolerance,
      w: tolerance * 2,
      h: tolerance * 2,
    });
    const options = { tolerance, resolve: this.get };
    return (
      topmostHit(
        near.filter((object) => object.type !== "frame"),
        point,
        options,
      ) ?? topmostHit(near, point, options)
    );
  }

  private refresh(id: string): void {
    const previous = this.entries.get(id);
    if (previous !== undefined) this.tree.remove(previous);
    const map = this.map.get(id);
    const object = map === undefined ? null : readObject(map);
    if (object === null) {
      this.objects.delete(id);
      this.entries.delete(id);
      return;
    }
    const entry = entryOf(object);
    this.objects.set(id, object);
    this.entries.set(id, entry);
    this.tree.insert(entry);
  }
}
