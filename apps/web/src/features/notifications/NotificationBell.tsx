import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useCallback } from "react";
import type { RealtimeEvent } from "../../api/gen";
import { Link } from "../../ui/Link";
import { showToast } from "../../ui/Toasts";
import { useNotificationEvents } from "../realtime/useNotificationEvents";
import {
  isNotificationsQuery,
  notificationKinds,
  unreadNotificationsQuery,
} from "./queries";

/** Shows the unread count. The notification socket keeps it current, so it does not poll. */
export function NotificationBell() {
  const queryClient = useQueryClient();
  const unread = useInfiniteQuery(unreadNotificationsQuery());
  const onEvent = useCallback(
    (event: RealtimeEvent) => {
      if (event.type !== "notification.created") return;
      void queryClient.invalidateQueries({ predicate: isNotificationsQuery });
      showToast({ title: notificationKinds[event.notification.kind] });
    },
    [queryClient],
  );
  useNotificationEvents(onEvent);

  const firstPage = unread.data?.pages[0];
  const count = firstPage?.items.length ?? 0;
  const shown = firstPage?.next_cursor ? `${count}+` : String(count);
  const label =
    count === 0 ? "Notifications" : `Notifications, ${shown} unread`;

  return (
    <Link
      to="/notifications"
      aria-label={label}
      className="rounded-control hover:bg-paper relative inline-flex p-2"
    >
      <Bell aria-hidden size={18} />
      {count > 0 ? (
        <span
          aria-hidden
          className="bg-accent text-on-accent absolute -end-1 -top-1 min-w-5 rounded-full px-1 text-center text-xs font-bold"
        >
          {shown}
        </span>
      ) : null}
    </Link>
  );
}
