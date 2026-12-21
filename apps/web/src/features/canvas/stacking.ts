import { compareZ, generateNKeysBetween, keyAbove } from "@mirro/board-model";

interface Ordered {
  id: string;
  z: string;
}

/** New z keys for the selection, keyed by object id. An empty map means no change. */
type Restack = Map<string, string>;

function place(
  selection: Ordered[],
  below: string | null,
  above: string | null,
): Restack {
  const keys = generateNKeysBetween(below, above, selection.length);
  return new Map(
    selection.map((object, index) => [object.id, keys[index] ?? ""]),
  );
}

/**
 * Moves the selection one step up, above the next object that is not selected.
 * The selected objects keep their order between themselves.
 */
export function raise(
  objects: readonly Ordered[],
  ids: ReadonlySet<string>,
): Restack {
  const sorted = [...objects].sort(compareZ);
  const selection = sorted.filter((object) => ids.has(object.id));
  const last = sorted.findLastIndex((object) => ids.has(object.id));
  const step = sorted.findIndex(
    (object, index) => index > last && !ids.has(object.id),
  );
  const target = sorted[step];
  if (selection.length === 0 || target === undefined) return new Map();
  const above = sorted.slice(step + 1).find((object) => object.z > target.z);
  return place(selection, target.z, above?.z ?? null);
}

/** Moves the selection one step down, below the previous object that is not selected. */
export function lower(
  objects: readonly Ordered[],
  ids: ReadonlySet<string>,
): Restack {
  const sorted = [...objects].sort(compareZ);
  const selection = sorted.filter((object) => ids.has(object.id));
  const first = sorted.findIndex((object) => ids.has(object.id));
  const step = sorted.findLastIndex(
    (object, index) => index < first && !ids.has(object.id),
  );
  const target = sorted[step];
  if (selection.length === 0 || target === undefined) return new Map();
  const below = sorted.slice(0, step).findLast((object) => object.z < target.z);
  return place(selection, below?.z ?? null, target.z);
}

/** Returns keys above every object, in order, for new copies. */
export function keysOnTop(
  objects: readonly Ordered[],
  count: number,
): string[] {
  if (count === 0) return [];
  const first = keyAbove(objects.map((object) => object.z));
  return [first, ...generateNKeysBetween(first, null, count - 1)];
}
