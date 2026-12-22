import { useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "../app/AppHeader";
import { useUser } from "../features/auth/useUser";
import { BoardGridSkeleton } from "../features/boards/BoardCard";
import { RecentBoards } from "../features/boards/RecentBoards";
import { workspacesQuery } from "../features/workspaces/queries";
import {
  WorkspaceList,
  WorkspaceListSkeleton,
} from "../features/workspaces/WorkspaceList";
import { PageLayout, PageSkeleton } from "../ui/PageLayout";

export const Route = createFileRoute("/_auth/")({
  loader: ({ context }) =>
    context.queryClient.infiniteQuery({
      ...workspacesQuery(),
      staleTime: "static",
    }),
  pendingComponent: () => (
    <PageSkeleton header={<AppHeader />} label="Loading your workspaces.">
      <BoardGridSkeleton
        count={4}
        columns="grid-cols-[repeat(auto-fill,minmax(200px,1fr))]"
      />
      <WorkspaceListSkeleton />
    </PageSkeleton>
  ),
  component: HomePage,
});

function HomePage() {
  const context = Route.useRouteContext();
  const user = useUser() ?? context.user;
  const firstName = user.name.trim().split(/\s+/)[0] ?? user.name;
  const { data } = useSuspenseInfiniteQuery(workspacesQuery());
  const hasWorkspaces = data.pages.some((page) => page.items.length > 0);
  return (
    <PageLayout
      header={<AppHeader />}
      title={`Good to see you, ${firstName}`}
      documentTitle="Home"
    >
      {hasWorkspaces ? <RecentBoards /> : null}
      <WorkspaceList />
    </PageLayout>
  );
}
