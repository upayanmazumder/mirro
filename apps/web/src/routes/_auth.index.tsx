import { useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { AppHeader } from "../app/AppHeader";
import { useUser } from "../features/auth/useUser";
import { RecentBoards } from "../features/boards/RecentBoards";
import { workspacesQuery } from "../features/workspaces/queries";
import { WorkspaceList } from "../features/workspaces/WorkspaceList";
import { PageLayout } from "../ui/PageLayout";

export const Route = createFileRoute("/_auth/")({
  loader: ({ context }) =>
    context.queryClient.infiniteQuery({
      ...workspacesQuery(),
      staleTime: "static",
    }),
  pendingComponent: lazyRouteComponent(
    () => import("../app/PendingPages"),
    "HomePending",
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
