import {
  getWorkspaceOptions,
  listWorkspaceMembersInfiniteOptions,
  listWorkspacesInfiniteOptions,
} from "../../api/gen/@tanstack/react-query.gen";
import { withCursorPages } from "../../api/pages";

export const workspacesQuery = () =>
  withCursorPages(listWorkspacesInfiniteOptions({}));

export const workspaceQuery = (workspaceId: string) =>
  getWorkspaceOptions({ path: { workspace_id: workspaceId } });

export const workspaceMembersQuery = (workspaceId: string) =>
  withCursorPages(
    listWorkspaceMembersInfiniteOptions({
      path: { workspace_id: workspaceId },
    }),
  );
