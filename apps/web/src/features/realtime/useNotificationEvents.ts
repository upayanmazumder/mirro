import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import type { RealtimeEvent } from "../../api/gen";
import { configQuery } from "../../api/client";
import { NotificationSocket } from "./notificationSocket";
import { notificationSocketUrl, notificationTicket } from "./ticket";

let shared: { socket: NotificationSocket; users: number } | null = null;

/** Shares one notification socket across every caller in the tab. */
function acquire(syncUrl: string) {
  shared ??= {
    socket: new NotificationSocket({
      url: notificationSocketUrl(syncUrl),
      ticket: notificationTicket,
    }),
    users: 0,
  };
  shared.users += 1;
  const current = shared;
  return () => {
    current.users -= 1;
    if (current.users > 0 || shared !== current) return;
    current.socket.destroy();
    shared = null;
  };
}

/** Calls `listener` for each event on the user's notification socket while the caller is mounted. */
export function useNotificationEvents(
  listener: (event: RealtimeEvent) => void,
) {
  const { data: config } = useSuspenseQuery(configQuery());
  useEffect(() => {
    const release = acquire(config.sync_url);
    const stop = shared?.socket.onEvent(listener);
    return () => {
      stop?.();
      release();
    };
  }, [config.sync_url, listener]);
}
