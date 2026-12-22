import type { QueryClient } from "@tanstack/react-query";
import { toUserMessage } from "../../api/errors";
import { restoreVersion, type RealtimeEvent } from "../../api/gen";
import { showToast } from "../../ui/Toasts";
import { versionsQuery } from "./queries";

export const RESTORE_WARNING =
  "This replaces the board for everyone. Your current board is saved as a version first.";

export const restoredBySomeone = {
  title: "Someone restored a saved version",
  description:
    "The board now shows that version. The board from before is in History.",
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

/**
 * Tells the restorer that the restore worked, with an Undo that restores the board saved just before it.
 * The toast can outlive the History panel, so Undo calls the API itself.
 */
export function showRestored(
  queryClient: QueryClient,
  boardId: string,
  preRestoreVersionId: string,
) {
  showToast({
    title: "Version restored",
    tone: "success",
    action: {
      label: "Undo",
      onAction: () => {
        localRestores.add(preRestoreVersionId);
        restoreVersion({
          path: { board_id: boardId, version_id: preRestoreVersionId },
          throwOnError: true,
        })
          .then(
            () => showToast({ title: "Restore undone", tone: "success" }),
            (error: unknown) => {
              localRestores.take(preRestoreVersionId);
              showToast({
                title: "The restore was not undone",
                description: toUserMessage(error),
                tone: "danger",
              });
            },
          )
          .finally(
            () =>
              void queryClient.invalidateQueries({
                queryKey: versionsQuery(boardId).queryKey,
              }),
          );
      },
    },
  });
}
