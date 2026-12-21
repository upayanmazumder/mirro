import type { Query } from "@tanstack/react-query";
import type { Notification } from "../../api/gen";
import { listNotificationsInfiniteOptions } from "../../api/gen/@tanstack/react-query.gen";
import { withCursorPages } from "../../api/pages";

export const notificationsQuery = () =>
  withCursorPages(listNotificationsInfiniteOptions({}));

export const unreadNotificationsQuery = () =>
  withCursorPages(
    listNotificationsInfiniteOptions({ query: { unread: true } }),
  );

/** Matches every notification list, whatever its filters. */
export function isNotificationsQuery(query: Query) {
  const [key] = query.queryKey as [{ _id?: string } | undefined];
  return key?._id === "listNotifications";
}

export const notificationKinds: Record<Notification["kind"], string> = {
  mention: "Someone mentioned you in a comment.",
  reply: "Someone replied in a thread that you follow.",
  ai_job: "An AI job finished.",
};
