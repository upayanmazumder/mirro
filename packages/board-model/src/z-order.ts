import { generateKeyBetween } from "fractional-indexing";

export { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

interface Ordered {
  id: string;
  z: string;
}

/** Orders objects back to front. Keys compare by code unit, which matches the base-62 digit order. */
export function compareZ(a: Ordered, b: Ordered): number {
  if (a.z !== b.z) return a.z < b.z ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** Longest order key the sync service accepts. Generated keys stay far shorter. */
const MAX_ORDER_KEY = 256;

/**
 * Returns a key above every given key, for an object that goes on top.
 * Skips keys over the cap, because the key generator recurses once per character.
 */
export function keyAbove(keys: Iterable<string>): string {
  let top: string | null = null;
  for (const key of keys) {
    if (key === "" || key.length > MAX_ORDER_KEY) continue;
    if (top === null || key > top) top = key;
  }
  return generateKeyBetween(top, null);
}
