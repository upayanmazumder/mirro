import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "../features/auth/AppHeader";
import { workspaceMembersQuery, workspaceQuery } from "../features/workspaces/queries";
import { WorkspaceMembers } from "../features/workspaces/WorkspaceMembers";
import { WorkspaceName } from "../features/workspaces/WorkspaceName";
import { PageLayout } from "../ui/PageLayout";

export const Route = createFileRoute("/_auth/w/$workspaceId_/settings")({
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.ensureQueryData(workspaceQuery(params.workspaceId)),
      context.queryClient.ensureInfiniteQueryData(workspaceMembersQuery(params.workspaceId)),
    ]),
  component: SettingsPage,
});

function SettingsPage() {
  const { workspaceId } = Route.useParams();
  return (
    <PageLayout header={<AppHeader />} title="Workspace settings">
      <WorkspaceName workspaceId={workspaceId} />
      <h2 className="text-xl font-bold">Members</h2>
      <WorkspaceMembers workspaceId={workspaceId} />
    </PageLayout>
  );
}
