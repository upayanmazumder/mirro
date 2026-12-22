import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "../app/AppHeader";
import {
  workspaceMembersQuery,
  workspaceQuery,
} from "../features/workspaces/queries";
import { WorkspaceAppearance } from "../features/workspaces/WorkspaceAppearance";
import { WorkspaceIcon } from "../features/workspaces/WorkspaceIcon";
import {
  MembersSkeleton,
  WorkspaceMembers,
} from "../features/workspaces/WorkspaceMembers";
import { WorkspaceName } from "../features/workspaces/WorkspaceName";
import { PageLayout, PageSkeleton } from "../ui/PageLayout";

export const Route = createFileRoute("/_auth/w/$workspaceId_/settings")({
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.query({
        ...workspaceQuery(params.workspaceId),
        staleTime: "static",
      }),
      context.queryClient.infiniteQuery({
        ...workspaceMembersQuery(params.workspaceId),
        staleTime: "static",
      }),
    ]),
  pendingComponent: () => (
    <PageSkeleton header={<AppHeader />} label="Loading the members.">
      <MembersSkeleton />
    </PageSkeleton>
  ),
  component: SettingsPage,
});

function SettingsPage() {
  const { workspaceId } = Route.useParams();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  return (
    <PageLayout
      header={<AppHeader />}
      title="Workspace settings"
      leading={<WorkspaceIcon workspace={workspace} size={48} />}
    >
      <WorkspaceName workspaceId={workspaceId} />
      {workspace.capabilities.includes("member.manage") ? (
        <section aria-labelledby="look-heading" className="flex flex-col gap-4">
          <h2 id="look-heading" className="text-2xl">
            Icon and color
          </h2>
          <WorkspaceAppearance workspaceId={workspaceId} />
        </section>
      ) : null}
      <section
        aria-labelledby="members-heading"
        className="flex flex-col gap-4"
      >
        <h2 id="members-heading" className="text-2xl">
          Members
        </h2>
        <WorkspaceMembers workspaceId={workspaceId} />
      </section>
    </PageLayout>
  );
}
