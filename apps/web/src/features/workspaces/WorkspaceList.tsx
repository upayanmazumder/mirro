import { useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { Button } from "../../ui/Button";
import { Link } from "../../ui/Link";
import { workspacesQuery } from "./queries";

export function WorkspaceList() {
  const { data, hasNextPage, fetchNextPage, isFetchingNextPage } =
    useSuspenseInfiniteQuery(workspacesQuery());
  const workspaces = data.pages.flatMap((page) => page.items);

  if (workspaces.length === 0)
    return <p>You have no workspaces. Create one to start.</p>;

  return (
    <section
      aria-labelledby="workspaces-heading"
      className="flex flex-col gap-3"
    >
      <h2 id="workspaces-heading" className="text-xl font-bold">
        Your workspaces
      </h2>
      <ul className="flex flex-col gap-2">
        {workspaces.map((workspace) => (
          <li key={workspace.id}>
            <Link
              to="/w/$workspaceId"
              params={{ workspaceId: workspace.id }}
              className="rounded-control border-grid bg-rail flex justify-between border p-3"
            >
              <span className="font-bold">{workspace.name}</span>
              <span className="capitalize">{workspace.role}</span>
            </Link>
          </li>
        ))}
      </ul>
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
