import { ApiError } from "../../api/errors";
import { errors } from "../../api/errors.gen";
import {
  createBoardRealtimeTicket,
  createNotificationRealtimeTicket,
} from "../../api/gen";
import type { TicketSource } from "./provider";

/** These statuses mean that the user cannot open the board, so a retry cannot help. */
const FINAL_STATUSES: ReadonlySet<number> = new Set([401, 403, 404]);

export function boardTicketSource(boardId: string): TicketSource {
  return async () => {
    try {
      const { data } = await createBoardRealtimeTicket({
        path: { board_id: boardId },
        throwOnError: true,
      });
      return data.ticket;
    } catch (error) {
      if (
        error instanceof ApiError &&
        FINAL_STATUSES.has(errors[error.code].status)
      )
        return null;
      throw error;
    }
  };
}

export function boardSocketUrl(syncUrl: string, boardId: string) {
  return (ticket: string) => {
    const url = new URL(`/v1/boards/${encodeURIComponent(boardId)}`, syncUrl);
    url.searchParams.set("ticket", ticket);
    return url.toString();
  };
}

export async function notificationTicket(): Promise<string | null> {
  try {
    const { data } = await createNotificationRealtimeTicket({
      throwOnError: true,
    });
    return data.ticket;
  } catch (error) {
    if (error instanceof ApiError && errors[error.code].status === 401)
      return null;
    throw error;
  }
}

export function notificationSocketUrl(syncUrl: string) {
  return (ticket: string) => {
    const url = new URL("/v1/notifications", syncUrl);
    url.searchParams.set("ticket", ticket);
    return url.toString();
  };
}
