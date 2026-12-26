import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { AppHeader } from "../app/AppHeader";
import { DevicePushCard } from "../features/notifications/DevicePushCard";
import { NotificationList } from "../features/notifications/NotificationList";
import { notificationsQuery } from "../features/notifications/queries";
import { PageLayout } from "../ui/PageLayout";

export const Route = createFileRoute("/_auth/notifications")({
  loader: ({ context }) =>
    context.queryClient.infiniteQuery({
      ...notificationsQuery(),
      staleTime: "static",
    }),
  pendingComponent: lazyRouteComponent(
    () => import("../app/PendingPages"),
    "NotificationsPending",
  ),
  component: () => (
    <PageLayout header={<AppHeader />} title="Notifications">
      <div className="flex flex-col gap-6">
        <DevicePushCard />
        <NotificationList />
      </div>
    </PageLayout>
  ),
});
