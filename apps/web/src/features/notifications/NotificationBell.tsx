import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useCallback } from "react";
import { Dialog, DialogTrigger, Heading } from "react-aria-components";
import { toUserMessage } from "../../api/errors";
import type { RealtimeEvent } from "../../api/gen";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { Link } from "../../ui/Link";
import { Popover } from "../../ui/Popover";
import { showToast } from "../../ui/Toasts";
import { useNotificationEvents } from "../realtime/useNotificationEvents";
import { NotificationGroups, NotificationSkeleton } from "./NotificationList";
import {
  notificationsQuery,
  notificationText,
  refreshNotifications,
  unreadNotificationsQuery,
  useReadNotifications,
} from "./queries";

/** The popover shows the newest notifications. "See all" opens the full list. */
const SHOWN = 8;

/** Shows the unread count. The notification socket keeps it current, so it does not poll. */
export function NotificationBell() {
  const queryClient = useQueryClient();
  const unread = useInfiniteQuery(unreadNotificationsQuery());
  const onEvent = useCallback(
    (event: RealtimeEvent) => {
      if (event.type !== "notification.created") return;
      void refreshNotifications(queryClient);
      showToast({ title: notificationText(event.notification) });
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
    <DialogTrigger>
      <Button
        variant="quiet"
        isIconOnly
        aria-label={label}
        className="relative"
      >
        <Bell aria-hidden size={20} />
        {count > 0 ? (
          <span
            aria-hidden
            className="bg-accent text-on-accent absolute end-0.5 top-0.5 min-w-5 rounded-full px-1 text-center text-xs leading-5 font-bold"
          >
            {shown}
          </span>
        ) : null}
      </Button>
      <Popover
        placement="bottom end"
        className="w-[min(24rem,calc(100vw-1.5rem))]"
      >
        <Dialog className="outline-none">
          {({ close }) => <NotificationPanel close={close} />}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

function NotificationPanel({ close }: { close: () => void }) {
  const query = useInfiniteQuery(notificationsQuery());
  const read = useReadNotifications();
  const notifications = query.data?.pages[0]?.items ?? [];
  const unread = notifications
    .filter((notification) => notification.read_at === null)
    .map(({ id }) => id);

  return (
    <div className="flex flex-col">
      <div className="border-line flex items-center justify-between gap-2 border-b px-4 py-2">
        <Heading slot="title" className="font-heading text-lg">
          Notifications
        </Heading>
        <Button
          variant="quiet"
          size="sm"
          isDisabled={unread.length === 0}
          onPress={() => read.mutate({ body: { ids: unread } })}
        >
          Mark all as read
        </Button>
      </div>
      <div className="max-h-[min(60dvh,26rem)] overflow-auto p-2">
        {query.isPending ? (
          <div role="status">
            <span className="sr-only">Loading your notifications.</span>
            <NotificationSkeleton count={4} />
          </div>
        ) : query.isError ? (
          <p role="alert" className="text-danger p-2">
            {toUserMessage(query.error)}
          </p>
        ) : notifications.length === 0 ? (
          <EmptyState pose="sleep" title="You're all caught up." />
        ) : (
          <NotificationGroups
            notifications={notifications.slice(0, SHOWN)}
            onOpen={close}
          />
        )}
      </div>
      <div className="border-line border-t p-2">
        <Link
          to="/notifications"
          onPress={close}
          className="rounded-control text-accent hovered:bg-accent-soft focus-visible:ring-accent flex min-h-10 items-center justify-center font-bold outline-none focus-visible:ring-2"
        >
          See all
        </Link>
      </div>
    </div>
  );
}
