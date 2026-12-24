import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";
import { AppHeader } from "../app/AppHeader";
import {
  workspaceMembersQuery,
  workspaceQuery,
} from "../features/workspaces/queries";
import { DeleteWorkspace } from "../features/workspaces/DeleteWorkspace";
import { WorkspaceAppearance } from "../features/workspaces/WorkspaceAppearance";
import { WorkspaceIcon } from "../features/workspaces/WorkspaceIcon";
import { WorkspaceMembers } from "../features/workspaces/WorkspaceMembers";
import { WorkspaceName } from "../features/workspaces/WorkspaceName";
import { PageLayout } from "../ui/PageLayout";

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
  pendingComponent: lazyRouteComponent(
    () => import("../app/PendingPages"),
    "SettingsPending",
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
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-8">
          <section
            aria-labelledby="general-heading"
            className="flex flex-col gap-4"
          >
            <h2 id="general-heading" className="text-2xl">
              General
            </h2>
            <div className="flex flex-col gap-6">
              <WorkspaceName workspaceId={workspaceId} />
              {workspace.capabilities.includes("member.manage") ? (
                <WorkspaceAppearance workspaceId={workspaceId} />
              ) : null}
            </div>
          </section>
          <DeleteWorkspace workspaceId={workspaceId} />
        </div>
        <section
          aria-labelledby="members-heading"
          className="flex flex-col gap-4"
        >
          <h2 id="members-heading" className="text-2xl">
            Members
          </h2>
          <WorkspaceMembers workspaceId={workspaceId} />
        </section>
      </div>
    </PageLayout>
  );
}
