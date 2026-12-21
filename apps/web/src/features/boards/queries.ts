import { z } from "zod";
import {
  getBoardOptions,
  listBoardMembersInfiniteOptions,
  listBoardsInfiniteOptions,
  listShareLinksInfiniteOptions,
} from "../../api/gen/@tanstack/react-query.gen";
import { zListBoardsQuery } from "../../api/gen/zod.gen";
import { cursorPages } from "../../api/pages";

/** The board list keeps sort and search in the URL. The generated schema validates both. */
export const boardListSearch = zListBoardsQuery.pick({ sort: true, q: true });
export type BoardListSearch = z.infer<typeof boardListSearch>;

export const boardsQuery = (workspaceId: string, search: BoardListSearch) => ({
  ...listBoardsInfiniteOptions({ path: { workspace_id: workspaceId }, query: search }),
  ...cursorPages,
});

export const boardQuery = (boardId: string) => getBoardOptions({ path: { board_id: boardId } });

export const boardMembersQuery = (boardId: string) => ({
  ...listBoardMembersInfiniteOptions({ path: { board_id: boardId } }),
  ...cursorPages,
});

export const shareLinksQuery = (boardId: string) => ({
  ...listShareLinksInfiniteOptions({ path: { board_id: boardId } }),
  ...cursorPages,
});
