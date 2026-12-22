import type { Point } from "@mirro/board-model";
import type { Awareness } from "y-protocols/awareness";
import { throttle } from "../../lib/timing";
import { MAX_SELECTION, type PresenceUser, type PresenceView } from "./state";

/** Awareness sends at 30 Hz at most. */
export const PRESENCE_INTERVAL_MS = 33;
/** Followers redraw on each view change, so the view goes out at 10 Hz at most. */
export const VIEW_INTERVAL_MS = 100;

export type LocalPresence = {
  start: () => void;
  stop: () => void;
  setCursor: (cursor: Point | null) => void;
  setSelection: (selection: readonly string[]) => void;
  setView: (view: PresenceView) => void;
};

export function createLocalPresence(
  awareness: Awareness,
  user: PresenceUser,
): LocalPresence {
  let cursor: Point | null = null;
  let selection: string[] = [];
  let view: PresenceView | null = null;
  let active = false;
  const publish = throttle(PRESENCE_INTERVAL_MS, () => {
    if (active)
      awareness.setLocalState({
        user,
        cursor,
        selection,
        ...(view === null ? {} : { view }),
      });
  });
  // The view sends at once when its own throttle lets it through, so views leave 100 ms apart
  // however the cursor throttle is timed.
  const publishView = throttle(VIEW_INTERVAL_MS, (next: PresenceView) => {
    view = next;
    publish();
    publish.flush();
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
      publishView.cancel();
      awareness.setLocalState(null);
    },
    setCursor: (next) => {
      cursor = next;
      publish();
    },
    setSelection: (next) => {
      // Peers draw at most this many, and the sync service caps the state size.
      selection = next.slice(0, MAX_SELECTION);
      publish();
    },
    setView: publishView,
  };
}
