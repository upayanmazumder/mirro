import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { showToast } from "../../ui/Toasts";
import { versionsQuery } from "./queries";
import { localRestores, restoredBySomeone, type EventSource } from "./restore";

/**
 * Keeps the version list current and tells every user about a restore.
 * It runs while the board is open, so users with a closed panel also get the toast.
 */
export function useHistoryEvents(boardId: string, events: EventSource | null) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (events === null) return;
    const refresh = () =>
      void queryClient.invalidateQueries({
        queryKey: versionsQuery(boardId).queryKey,
      });
    return events.onEvent((event) => {
      if (event.type === "version.created" && event.board_id === boardId) {
        refresh();
      }
      if (event.type === "board.restored" && event.board_id === boardId) {
        refresh();
        if (!localRestores.take(event.version_id)) {
          showToast(restoredBySomeone);
        }
      }
    });
  }, [boardId, events, queryClient]);
}
