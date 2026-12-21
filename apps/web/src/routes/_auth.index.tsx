import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "../features/auth/AppHeader";
import { CreateWorkspaceForm } from "../features/workspaces/CreateWorkspaceForm";
import { workspacesQuery } from "../features/workspaces/queries";
import { WorkspaceList } from "../features/workspaces/WorkspaceList";
import { PageLayout } from "../ui/PageLayout";

export const Route = createFileRoute("/_auth/")({
  loader: ({ context }) =>
    context.queryClient.infiniteQuery({
      ...workspacesQuery(),
      staleTime: "static",
    }),
  component: () => (
    <PageLayout header={<AppHeader />} title="Workspaces">
      <WorkspaceList />
      <CreateWorkspaceForm />
    </PageLayout>
  ),
});
