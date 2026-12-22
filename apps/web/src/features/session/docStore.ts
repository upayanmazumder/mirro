import type * as Y from "yjs";

/** Marks session writes. The undo stack tracks only the objects map, so votes and timers stay out of Undo. */
export const SESSION_ORIGIN = "mirro.session";

export interface DocStore<T> {
  subscribe: (listener: () => void) => () => void;
  snapshot: () => T;
}

/**
 * Reads a value from Yjs types for useSyncExternalStore.
 * The snapshot keeps its identity until one of the types changes.
 */
export function createDocStore<T>(
  types: readonly Y.Map<unknown>[],
  read: () => T,
): DocStore<T> {
  let dirty = true;
  let value: T;
  return {
    subscribe: (listener) => {
      const onChange = () => {
        dirty = true;
        listener();
      };
      // A change between render and subscribe would go unseen, so the first read after subscribing is fresh.
      dirty = true;
      for (const type of types) type.observeDeep(onChange);
      return () => {
        for (const type of types) type.unobserveDeep(onChange);
      };
    },
    snapshot: () => {
      if (dirty) {
        value = read();
        dirty = false;
      }
      return value;
    },
  };
}
