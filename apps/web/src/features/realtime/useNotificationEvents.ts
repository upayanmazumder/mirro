import { useSuspenseQuery } from "@tanstack/react-query";
import {
  createContext,
  createElement,
  use,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { RealtimeEvent } from "../../api/gen";
import { configQuery } from "../../api/client";
import { NotificationSocket } from "./notificationSocket";
import { notificationSocketUrl, notificationTicket } from "./ticket";

const SocketContext = createContext<NotificationSocket | null>(null);

/**
 * Opens one notification socket for the signed-in pages.
 * It lives in the signed-in layout, so moving between app pages and a board keeps the same connection.
 */
export function NotificationEventsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { data: config } = useSuspenseQuery(configQuery());
  const [socket, setSocket] = useState<NotificationSocket | null>(null);
  useEffect(() => {
    const next = new NotificationSocket({
      url: notificationSocketUrl(config.sync_url),
      ticket: notificationTicket,
    });
    // The socket connects as it is created, so the effect creates it and hands it to the subscribers.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the socket is an external connection that only an effect may open.
    setSocket(next);
    return () => {
      next.destroy();
      setSocket(null);
    };
  }, [config.sync_url]);
  return createElement(SocketContext, { value: socket }, children);
}

/** Calls `listener` for each event on the user's notification socket while the caller is mounted. */
export function useNotificationEvents(
  listener: (event: RealtimeEvent) => void,
) {
  const socket = use(SocketContext);
  useEffect(() => socket?.onEvent(listener), [socket, listener]);
}
