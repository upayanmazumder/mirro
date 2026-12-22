import { useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { AtSign, MessageSquareReply, Sparkles } from "lucide-react";
import type { Notification } from "../../api/gen";
import { relativeTime } from "../../lib/relativeTime";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { Link } from "../../ui/Link";
import { Skeleton } from "../../ui/Skeleton";
import {
  groupByBoard,
  notificationsQuery,
  notificationText,
  useReadNotifications,
} from "./queries";

const icons = {
  mention: AtSign,
  reply: MessageSquareReply,
  ai_job: Sparkles,
} as const;

type NotificationGroupsProps = {
  notifications: readonly Notification[];
  /** Runs when a person opens a notification, after it is marked as read. */
  onOpen?: () => void;
};

/** Notifications under their board names. Each one opens its board, and its thread when it has one. */
export function NotificationGroups({
  notifications,
  onOpen,
}: NotificationGroupsProps) {
  const read = useReadNotifications();
  return (
    <div className="flex flex-col gap-4">
      {groupByBoard(notifications).map((group) => (
        <section key={group.items[0]?.board_id} className="flex flex-col gap-1">
          <h3 className="text-muted px-2 text-sm font-bold">{group.board}</h3>
          <ul className="flex flex-col">
            {group.items.map((notification) => {
              const Icon = icons[notification.kind];
              const unread = notification.read_at === null;
              return (
                <li key={notification.id}>
                  <Link
                    to="/b/$boardId"
                    params={{ boardId: notification.board_id }}
                    search={
                      notification.thread_id === null
                        ? {}
                        : { thread: notification.thread_id }
                    }
                    onPress={() => {
                      if (unread)
                        read.mutate({ body: { ids: [notification.id] } });
                      onOpen?.();
                    }}
                    className="rounded-control hovered:bg-paper focus-visible:ring-accent flex items-start gap-3 p-2 outline-none focus-visible:ring-2"
                  >
                    <Icon aria-hidden size={18} className="text-muted mt-0.5" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={unread ? "font-bold" : undefined}>
                        {notificationText(notification)}
                      </span>
                      <span className="text-muted text-sm">
                        {relativeTime(notification.created_at)}
                        {unread ? (
                          <span className="sr-only">, unread</span>
                        ) : null}
                      </span>
                    </span>
                    {unread ? (
                      <span
                        aria-hidden
                        className="bg-accent mt-2 size-2 shrink-0 rounded-full"
                      />
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Rows shaped like notifications, shown while the list loads. The caller says what loads. */
export function NotificationSkeleton({ count }: { count: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-2">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="rounded-control h-14" />
      ))}
    </div>
  );
}

export function NotificationList() {
  const query = useSuspenseInfiniteQuery(notificationsQuery());
  const notifications = query.data.pages.flatMap((page) => page.items);
  const unread = notifications
    .filter((notification) => notification.read_at === null)
    .map(({ id }) => id);
  const read = useReadNotifications();

  if (notifications.length === 0)
    return <EmptyState pose="sleep" title="You're all caught up." />;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button
          isDisabled={unread.length === 0}
          onPress={() => read.mutate({ body: { ids: unread } })}
        >
          Mark all as read
        </Button>
      </div>
      <NotificationGroups notifications={notifications} />
      {query.hasNextPage ? (
        <Button
          onPress={() => void query.fetchNextPage()}
          isPending={query.isFetchingNextPage}
        >
          Show more notifications
        </Button>
      ) : null}
    </div>
  );
}
