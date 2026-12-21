import type { RealtimeEvent } from "../../api/gen";

export const RESTORE_WARNING =
  "This replaces the board for everyone. Mirro saves the current board first.";

const RESTORED_DESCRIPTION =
  "The board now shows that version. Mirro saved the earlier board in History.";

export const restoredByYou = {
  title: "You restored a saved version",
  description: RESTORED_DESCRIPTION,
};

export const restoredBySomeone = {
  title: "Someone restored a saved version",
  description: RESTORED_DESCRIPTION,
};

/** The part of the realtime provider that history reads. */
export type EventSource = {
  onEvent: (listener: (event: RealtimeEvent) => void) => () => void;
};

/**
 * Remembers the restores that this tab started. The restorer gets a toast from the response,
 * so the realtime event that follows must not show a second toast.
 */
function createLocalRestores() {
  const versionIds = new Set<string>();
  return {
    add: (versionId: string) => versionIds.add(versionId),
    /** Returns true once for a restore that this tab started. */
    take: (versionId: string) => versionIds.delete(versionId),
  };
}

export const localRestores = createLocalRestores();
