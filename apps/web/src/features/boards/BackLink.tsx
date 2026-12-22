import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useEffect } from "react";
import { Link } from "../../ui/Link";
import { Tooltip } from "../../ui/Tooltip";
import { workspacesQuery } from "../workspaces/queries";

const linkClassName =
  "rounded-control text-ink hovered:bg-paper grid size-10 shrink-0 place-items-center transition-colors duration-(--dur-fast) pointer-coarse:size-11";

/**
 * Finds the board's workspace among the workspaces of this account.
 * A guest who joined through a share link is not a member, so the workspace is not in the list,
 * and asking the API for it would only answer 404.
 */
function useMemberWorkspace(workspaceId: string) {
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useInfiniteQuery(workspacesQuery());
  const found = data?.pages
    .flatMap((page) => page.items)
    .find((workspace) => workspace.id === workspaceId);
  const needsMore = found === undefined && hasNextPage && !isFetchingNextPage;
  useEffect(() => {
    if (needsMore) void fetchNextPage();
  }, [needsMore, fetchNextPage]);
  return found;
}

/** Leads members back to the workspace of the board and everyone else to the home page. */
export function BackLink({ workspaceId }: { workspaceId: string }) {
  const workspace = useMemberWorkspace(workspaceId);
  const label = `Back to ${workspace?.name ?? "home"}`;
  return (
    <Tooltip label={label} placement="bottom">
      {workspace === undefined ? (
        <Link to="/" aria-label={label} className={linkClassName}>
          <ArrowLeft aria-hidden size={20} />
        </Link>
      ) : (
        <Link
          to="/w/$workspaceId"
          params={{ workspaceId: workspace.id }}
          aria-label={label}
          className={linkClassName}
        >
          <ArrowLeft aria-hidden size={20} />
        </Link>
      )}
    </Tooltip>
  );
}
