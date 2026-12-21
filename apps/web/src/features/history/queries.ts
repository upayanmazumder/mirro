import {
  listBoardMembersInfiniteOptions,
  listVersionsInfiniteOptions,
} from "../../api/gen/@tanstack/react-query.gen";
import { withCursorPages } from "../../api/pages";

export const versionsQuery = (boardId: string) =>
  withCursorPages(listVersionsInfiniteOptions({ path: { board_id: boardId } }));

/** The same key as the Share dialog list, so both read one cache entry. */
export const membersQuery = (boardId: string) =>
  withCursorPages(
    listBoardMembersInfiniteOptions({ path: { board_id: boardId } }),
  );
