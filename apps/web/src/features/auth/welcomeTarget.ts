import { listBoards, listWorkspaces } from "../../api/gen";

/**
 * Where a new account lands. Sign-up makes one workspace with the "Welcome to Mirro" board,
 * so the first board of the first workspace is that board. The home page is the fallback
 * when the board is not there yet or a request fails, because sign-up has already worked.
 */
export async function welcomeTarget(): Promise<string> {
  try {
    const { data: workspaces } = await listWorkspaces({
      query: { limit: 1 },
      throwOnError: true,
    });
    const workspace = workspaces.items[0];
    if (workspace === undefined) return "/";
    const { data: boards } = await listBoards({
      path: { workspace_id: workspace.id },
      query: { limit: 1, sort: "-created_at" },
      throwOnError: true,
    });
    const board = boards.items[0];
    return board === undefined ? "/" : `/b/${board.id}`;
  } catch {
    return "/";
  }
}
