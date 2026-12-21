import {
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
} from "@tanstack/react-query";
import { toUserMessage } from "../../api/errors";
import type { Notification } from "../../api/gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import { Link } from "../../ui/Link";
import { notificationsQuery } from "./queries";

const kinds: Record<Notification["kind"], string> = {
  mention: "Someone mentioned you in a comment.",
  reply: "Someone replied in a thread that you follow.",
  ai_job: "An AI job finished.",
};

export function NotificationList() {
  const queryClient = useQueryClient();
  const query = useSuspenseInfiniteQuery(notificationsQuery());
  const notifications = query.data.pages.flatMap((page) => page.items);
  const unread = notifications
    .filter((notification) => notification.read_at === null)
    .map(({ id }) => id);
  const read = useMutation({
    ...mutations.readNotifications(),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: notificationsQuery().queryKey,
      }),
  });

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button
          isDisabled={unread.length === 0}
          isPending={read.isPending}
          onPress={() => read.mutate({ body: { ids: unread } })}
        >
          Mark these as read
        </Button>
      </div>
      <FormError message={read.error ? toUserMessage(read.error) : null} />
      {notifications.length === 0 ? (
        <p>You have no notifications.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {notifications.map((notification) => (
            <li
              key={notification.id}
              className={`rounded-control border-grid bg-rail flex flex-col gap-1 border p-3 ${notification.read_at ? "" : "border-s-accent border-s-4"}`}
            >
              <Link
                to="/b/$boardId"
                params={{ boardId: notification.board_id }}
                className="font-bold"
              >
                {kinds[notification.kind]}
              </Link>
              <span className="text-sm">
                {notification.read_at ? "Read" : "Unread"} ·{" "}
                {new Date(notification.created_at).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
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
