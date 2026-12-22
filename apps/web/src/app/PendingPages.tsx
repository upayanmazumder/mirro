import { BoardGridSkeleton } from "../features/boards/BoardCard";
import { NotificationSkeleton } from "../features/notifications/NotificationList";
import { WorkspaceListSkeleton } from "../features/workspaces/WorkspaceList";
import { MembersSkeleton } from "../features/workspaces/WorkspaceMembers";
import { PageSkeleton } from "../ui/PageLayout";
import { AppHeader } from "./AppHeader";

// The router never splits a pending component, so the routes load these through lazyRouteComponent.
// Written inline in a route file, they would pull the header and its menus into the entry chunk.

export function HomePending() {
  return (
    <PageSkeleton header={<AppHeader />} label="Loading your workspaces.">
      <BoardGridSkeleton
        count={4}
        columns="grid-cols-[repeat(auto-fill,minmax(200px,1fr))]"
      />
      <WorkspaceListSkeleton />
    </PageSkeleton>
  );
}

export function NotificationsPending() {
  return (
    <PageSkeleton header={<AppHeader />} label="Loading your notifications.">
      <NotificationSkeleton count={6} />
    </PageSkeleton>
  );
}

export function WorkspacePending() {
  return (
    <PageSkeleton header={<AppHeader />} label="Loading the boards.">
      <BoardGridSkeleton
        count={6}
        columns="grid-cols-[repeat(auto-fill,minmax(240px,1fr))]"
      />
    </PageSkeleton>
  );
}

export function SettingsPending() {
  return (
    <PageSkeleton header={<AppHeader />} label="Loading the members.">
      <MembersSkeleton />
    </PageSkeleton>
  );
}
