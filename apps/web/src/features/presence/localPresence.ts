import type { Point } from "@mirro/board-model";
import type { Awareness } from "y-protocols/awareness";
import { throttle } from "../../lib/timing";
import type { PresenceUser } from "./state";

/** Awareness sends at 30 Hz at most. */
export const PRESENCE_INTERVAL_MS = 33;

export type LocalPresence = {
  start: () => void;
  stop: () => void;
  setCursor: (cursor: Point | null) => void;
  setSelection: (selection: readonly string[]) => void;
};

export function createLocalPresence(
  awareness: Awareness,
  user: PresenceUser,
): LocalPresence {
  let cursor: Point | null = null;
  let selection: string[] = [];
  let active = false;
  const publish = throttle(PRESENCE_INTERVAL_MS, () => {
    if (active) awareness.setLocalState({ user, cursor, selection });
  });

  return {
    start: () => {
      active = true;
      publish();
      publish.flush();
    },
    stop: () => {
      active = false;
      publish.cancel();
      awareness.setLocalState(null);
    },
    setCursor: (next) => {
      cursor = next;
      publish();
    },
    setSelection: (next) => {
      selection = [...next];
      publish();
    },
  };
}
