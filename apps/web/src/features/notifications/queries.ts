import {
  hashKey,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type Query,
  type QueryClient,
} from "@tanstack/react-query";
import type {
  Notification,
  NotificationList as NotificationPage,
} from "../../api/gen";
import { listNotificationsInfiniteOptions } from "../../api/gen/@tanstack/react-query.gen";
import { toUserMessage } from "../../api/errors";
import { mutations } from "../../api/mutations";
import { showToast } from "../../ui/Toasts";
import { withCursorPages } from "../../api/pages";

export const notificationsQuery = () =>
  withCursorPages(listNotificationsInfiniteOptions({}));

export const unreadNotificationsQuery = () =>
  withCursorPages(
    listNotificationsInfiniteOptions({ query: { unread: true } }),
  );

/** Matches every notification list, whatever its filters. */
function isNotificationsQuery(query: Query) {
  const [key] = query.queryKey as [{ _id?: string } | undefined];
  return key?._id === "listNotifications";
}

/** One line that says who did what. The actor is unknown when their account is gone. */
export function notificationText(notification: Notification): string {
  const actor = notification.actor_name ?? "Someone";
  switch (notification.kind) {
    case "mention":
      return `${actor} mentioned you`;
    case "reply":
      return `${actor} replied to you`;
    case "ai_job":
      return `Mo finished on ${notification.board_name}`;
  }
}

/** Groups notifications by board name, keeping the newest first order inside and across groups. */
export function groupByBoard(
  notifications: readonly Notification[],
): { board: string; items: Notification[] }[] {
  const groups = new Map<string, Notification[]>();
  for (const notification of notifications) {
    const items = groups.get(notification.board_id);
    if (items) items.push(notification);
    else groups.set(notification.board_id, [notification]);
  }
  return [...groups.values()].map((items) => ({
    board: items[0]?.board_name ?? "",
    items,
  }));
}

/** Reloads every notification list, such as after the socket reports a new one. */
export function refreshNotifications(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ predicate: isNotificationsQuery });
}

type Pages = InfiniteData<NotificationPage>;

/**
 * Marks notifications as read. Every list shows the change before the server answers,
 * and goes back to its earlier state when the request fails.
 */
export function useReadNotifications() {
  const queryClient = useQueryClient();
  return useMutation({
    ...mutations.readNotifications(),
    onMutate: async ({ body }) => {
      await queryClient.cancelQueries({ predicate: isNotificationsQuery });
      const previous = queryClient.getQueriesData<Pages>({
        predicate: isNotificationsQuery,
      });
      const ids = new Set(body.ids);
      const readAt = new Date().toISOString();
      const unreadKey = hashKey(unreadNotificationsQuery().queryKey);
      for (const [key, data] of previous) {
        if (data === undefined) continue;
        // The unread list drops the read items. The full list keeps them and marks them read.
        const onlyUnread = hashKey(key) === unreadKey;
        queryClient.setQueryData<Pages>(key, {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: onlyUnread
              ? page.items.filter((item) => !ids.has(item.id))
              : page.items.map((item) =>
                  ids.has(item.id) && item.read_at === null
                    ? { ...item, read_at: readAt }
                    : item,
                ),
          })),
        });
      }
      return { previous };
    },
    onError: (error, _variables, context) => {
      for (const [key, data] of context?.previous ?? [])
        queryClient.setQueryData(key, data);
      showToast({ title: toUserMessage(error), tone: "danger" });
    },
    onSettled: () => refreshNotifications(queryClient),
  });
}
