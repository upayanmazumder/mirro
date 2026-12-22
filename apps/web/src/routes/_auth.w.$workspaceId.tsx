import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Settings } from "lucide-react";
import { AppHeader } from "../app/AppHeader";
import { BoardGridSkeleton } from "../features/boards/BoardCard";
import { BoardList } from "../features/boards/BoardList";
import { NewBoardButton } from "../features/boards/NewBoardDialog";
import { boardListSearch, boardsQuery } from "../features/boards/queries";
import { workspaceQuery } from "../features/workspaces/queries";
import { WorkspaceIcon } from "../features/workspaces/WorkspaceIcon";
import { Link } from "../ui/Link";
import { PageLayout, PageSkeleton } from "../ui/PageLayout";
import { Tooltip } from "../ui/Tooltip";

export const Route = createFileRoute("/_auth/w/$workspaceId")({
  validateSearch: boardListSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ context, params, deps }) =>
    Promise.all([
      context.queryClient.query({
        ...workspaceQuery(params.workspaceId),
        staleTime: "static",
      }),
      context.queryClient.infiniteQuery({
        ...boardsQuery(params.workspaceId, deps),
        staleTime: "static",
      }),
    ]),
  pendingComponent: () => (
    <PageSkeleton header={<AppHeader />} label="Loading the boards.">
      <BoardGridSkeleton
        count={6}
        columns="grid-cols-[repeat(auto-fill,minmax(240px,1fr))]"
      />
    </PageSkeleton>
  ),
  component: WorkspacePage,
});

function WorkspacePage() {
  const { workspaceId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  const canCreate = workspace.capabilities.includes("board.edit");
  return (
    <PageLayout
      header={<AppHeader />}
      title={workspace.name}
      leading={<WorkspaceIcon workspace={workspace} size={48} />}
      actions={
        <div className="flex items-center gap-2">
          <Tooltip label="Workspace settings" placement="bottom">
            <Link
              to="/w/$workspaceId/settings"
              params={{ workspaceId }}
              aria-label="Workspace settings"
              className="rounded-control hovered:bg-line/60 focus-visible:ring-accent grid size-10 place-items-center outline-none focus-visible:ring-2 pointer-coarse:size-11"
            >
              <Settings aria-hidden size={20} />
            </Link>
          </Tooltip>
          {canCreate ? <NewBoardButton workspaceId={workspaceId} /> : null}
        </div>
      }
    >
      <BoardList
        workspaceId={workspaceId}
        search={search}
        canCreate={canCreate}
        onSearchChange={(next) =>
          void navigate({ search: next, replace: true })
        }
      />
    </PageLayout>
  );
}
