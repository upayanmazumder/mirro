import {
  listBoardMembersInfiniteOptions,
  listBoardMembersOptions,
  listThreadsInfiniteOptions,
} from "../../api/gen/@tanstack/react-query.gen";
import { withCursorPages } from "../../api/pages";

export const threadsQuery = (boardId: string) =>
  withCursorPages(listThreadsInfiniteOptions({ path: { board_id: boardId } }));

/** The same key as the Share dialog list, so names come from one cache entry. */
export const membersQuery = (boardId: string) =>
  withCursorPages(
    listBoardMembersInfiniteOptions({ path: { board_id: boardId } }),
  );

/** The mention picker search. The generated query passes the abort signal, so a newer search cancels this one. */
export const memberSearchQuery = (boardId: string, q: string) =>
  listBoardMembersOptions({
    path: { board_id: boardId },
    query: { q, sort: "name", limit: 8 },
  });
