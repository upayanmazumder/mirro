import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { RealtimeEvent } from "../../api/gen";
import { threadsQuery } from "./queries";

/** The part of the realtime provider that comments read. */
export type EventSource = {
  onEvent: (listener: (event: RealtimeEvent) => void) => () => void;
};

const THREAD_EVENTS: ReadonlySet<RealtimeEvent["type"]> = new Set([
  "comment.created",
  "comment.updated",
  "comment.deleted",
  "thread.updated",
]);

/** Refetches the threads when another user changes a comment, so the panel and the pins stay current. */
export function useCommentEvents(boardId: string, events: EventSource | null) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (events === null) return;
    return events.onEvent((event) => {
      if (
        THREAD_EVENTS.has(event.type) &&
        "board_id" in event &&
        event.board_id === boardId
      ) {
        void queryClient.invalidateQueries({
          queryKey: threadsQuery(boardId).queryKey,
        });
      }
    });
  }, [boardId, events, queryClient]);
}
