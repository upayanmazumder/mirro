import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "../features/auth/AppHeader";
import { NotificationList } from "../features/notifications/NotificationList";
import { notificationsQuery } from "../features/notifications/queries";
import { PageLayout } from "../ui/PageLayout";

export const Route = createFileRoute("/_auth/notifications")({
  loader: ({ context }) =>
    context.queryClient.infiniteQuery({
      ...notificationsQuery(),
      staleTime: "static",
    }),
  component: () => (
    <PageLayout header={<AppHeader />} title="Notifications">
      <NotificationList />
    </PageLayout>
  ),
});
