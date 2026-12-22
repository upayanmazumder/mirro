import { z } from "zod/mini";
import {
  getBoardOptions,
  listBoardMembersInfiniteOptions,
  listBoardsInfiniteOptions,
  listShareLinksInfiniteOptions,
} from "../../api/gen/@tanstack/react-query.gen";
import { zListBoardsQuery } from "../../api/gen/zod.gen";
import { withCursorPages } from "../../api/pages";

/** The board list keeps sort and search in the URL. The generated schema validates both. */
export const boardListSearch = z.pick(zListBoardsQuery, {
  sort: true,
  q: true,
});
export type BoardListSearch = z.infer<typeof boardListSearch>;

export const boardsQuery = (workspaceId: string, search: BoardListSearch) =>
  withCursorPages(
    listBoardsInfiniteOptions({
      path: { workspace_id: workspaceId },
      query: search,
    }),
  );

export const boardQuery = (boardId: string) =>
  getBoardOptions({ path: { board_id: boardId } });

export const boardMembersQuery = (boardId: string) =>
  withCursorPages(
    listBoardMembersInfiniteOptions({ path: { board_id: boardId } }),
  );

export const shareLinksQuery = (boardId: string) =>
  withCursorPages(
    listShareLinksInfiniteOptions({ path: { board_id: boardId } }),
  );
