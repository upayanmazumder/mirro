import {
  getWorkspaceOptions,
  listWorkspaceMembersInfiniteOptions,
  listWorkspacesInfiniteOptions,
} from "../../api/gen/@tanstack/react-query.gen";
import { cursorPages } from "../../api/pages";

export const workspacesQuery = () => ({ ...listWorkspacesInfiniteOptions({}), ...cursorPages });

export const workspaceQuery = (workspaceId: string) => getWorkspaceOptions({ path: { workspace_id: workspaceId } });

export const workspaceMembersQuery = (workspaceId: string) => ({
  ...listWorkspaceMembersInfiniteOptions({ path: { workspace_id: workspaceId } }),
  ...cursorPages,
});
