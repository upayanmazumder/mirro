import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "../app/AppHeader";
import {
  NotificationList,
  NotificationSkeleton,
} from "../features/notifications/NotificationList";
import { notificationsQuery } from "../features/notifications/queries";
import { PageLayout, PageSkeleton } from "../ui/PageLayout";

export const Route = createFileRoute("/_auth/notifications")({
  loader: ({ context }) =>
    context.queryClient.infiniteQuery({
      ...notificationsQuery(),
      staleTime: "static",
    }),
  pendingComponent: () => (
    <PageSkeleton header={<AppHeader />} label="Loading your notifications.">
      <NotificationSkeleton count={6} />
    </PageSkeleton>
  ),
  component: () => (
    <PageLayout header={<AppHeader />} title="Notifications">
      <NotificationList />
    </PageLayout>
  ),
});
