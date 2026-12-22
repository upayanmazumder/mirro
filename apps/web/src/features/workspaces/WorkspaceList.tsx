import { useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { Link } from "../../ui/Link";
import { NewWorkspaceButton } from "./CreateWorkspaceDialog";
import { workspacesQuery } from "./queries";
import { WorkspaceIcon } from "./WorkspaceIcon";

export function WorkspaceList() {
  const { data, hasNextPage, fetchNextPage, isFetchingNextPage } =
    useSuspenseInfiniteQuery(workspacesQuery());
  const workspaces = data.pages.flatMap((page) => page.items);

  return (
    <section
      aria-labelledby="workspaces-heading"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="workspaces-heading" className="text-2xl">
          Your workspaces
        </h2>
        {workspaces.length > 0 ? <NewWorkspaceButton /> : null}
      </div>
      {workspaces.length === 0 ? (
        <EmptyState
          pose="sleep"
          title="Make your first workspace"
          body="A workspace holds your boards and the people you work with."
          action={<NewWorkspaceButton variant="primary" />}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {workspaces.map((workspace) => (
            <li key={workspace.id}>
              <Link
                to="/w/$workspaceId"
                params={{ workspaceId: workspace.id }}
                className="rounded-card border-line bg-surface shadow-paper hovered:border-muted focus-visible:ring-accent flex items-center gap-3 border p-3 outline-none focus-visible:ring-2"
              >
                <WorkspaceIcon workspace={workspace} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-bold">{workspace.name}</span>
                  <span className="text-muted text-sm capitalize">
                    {workspace.role}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {hasNextPage ? (
        <Button
          onPress={() => void fetchNextPage()}
          isPending={isFetchingNextPage}
        >
          Show more workspaces
        </Button>
      ) : null}
    </section>
  );
}
