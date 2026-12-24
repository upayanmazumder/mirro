import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { listBoardsInfiniteQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import {
  workspaceMembersQuery,
  workspaceQuery,
  workspacesQuery,
} from "./queries";

/**
 * Someone who left or deleted a workspace can no longer read it, so the page goes home first.
 * Its queries go after that, because a refetch on the open page would fail and show the error page.
 */
export function useLeave(workspaceId: string) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await queryClient.invalidateQueries({
      queryKey: workspacesQuery().queryKey,
    });
    await navigate({ to: "/", replace: true });
    for (const queryKey of [
      workspaceQuery(workspaceId).queryKey,
      workspaceMembersQuery(workspaceId).queryKey,
      listBoardsInfiniteQueryKey({ path: { workspace_id: workspaceId } }),
    ])
      queryClient.removeQueries({ queryKey });
  };
}
