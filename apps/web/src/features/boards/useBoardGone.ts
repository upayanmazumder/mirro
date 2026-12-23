import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { BoardRealtime } from "../realtime/useBoardRealtime";
import { boardQuery } from "./queries";

/**
 * When the server ends the open board, because it was deleted or access went away,
 * the page asks for the board again. The answer is the real not-found or error page.
 */
export function useBoardGone(
  boardId: string,
  realtime: BoardRealtime | null,
): void {
  const queryClient = useQueryClient();
  const provider = realtime?.provider;
  useEffect(() => {
    if (!provider) return;
    const ask = () =>
      void queryClient.resetQueries({
        queryKey: boardQuery(boardId).queryKey,
        exact: true,
      });
    const stopEvents = provider.onEvent((event) => {
      if (event.type === "board.deleted") ask();
    });
    const stopFinal = provider.onFinalClose(ask);
    return () => {
      stopEvents();
      stopFinal();
    };
  }, [boardId, provider, queryClient]);
}
