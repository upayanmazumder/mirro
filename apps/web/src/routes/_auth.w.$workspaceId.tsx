import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "../features/auth/AppHeader";
import { BoardList } from "../features/boards/BoardList";
import { CreateBoardForm } from "../features/boards/CreateBoardForm";
import { boardListSearch, boardsQuery } from "../features/boards/queries";
import { workspaceQuery } from "../features/workspaces/queries";
import { Link } from "../ui/Link";
import { PageLayout } from "../ui/PageLayout";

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
  component: WorkspacePage,
});

function WorkspacePage() {
  const { workspaceId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  return (
    <PageLayout
      header={<AppHeader />}
      title={workspace.name}
      actions={
        <Link
          to="/w/$workspaceId/settings"
          params={{ workspaceId }}
          className="text-accent font-bold underline"
        >
          Workspace settings
        </Link>
      }
    >
      <BoardList
        workspaceId={workspaceId}
        search={search}
        onSearchChange={(next) =>
          void navigate({ search: next, replace: true })
        }
      />
      {workspace.capabilities.includes("board.edit") ? (
        <CreateBoardForm workspaceId={workspaceId} />
      ) : null}
    </PageLayout>
  );
}
