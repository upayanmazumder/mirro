import {
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { toUserMessage } from "../../api/errors";
import type { Board, BoardList } from "../../api/gen";
import { listBoardsInfiniteQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { mutations } from "../../api/mutations";
import { showToast } from "../../ui/Toasts";
import { boardQuery } from "./queries";

/**
 * Renames a board. The board page and every board list show the new name before the server answers.
 * A failed rename puts the old name back and says why in a toast.
 */
export function useRenameBoard(board: Pick<Board, "id" | "workspace_id">) {
  const queryClient = useQueryClient();
  const boardKey = boardQuery(board.id).queryKey;
  // Without the search part, the key matches the list for every search and sort.
  const listKey = listBoardsInfiniteQueryKey({
    path: { workspace_id: board.workspace_id },
  });
  return useMutation({
    ...mutations.updateBoard(),
    onMutate: async ({ body }) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: boardKey }),
        queryClient.cancelQueries({ queryKey: listKey }),
      ]);
      const previousBoard = queryClient.getQueryData<Board>(boardKey);
      const previousLists = queryClient.getQueriesData<InfiniteData<BoardList>>(
        { queryKey: listKey },
      );
      const { name } = body;
      if (previousBoard)
        queryClient.setQueryData(boardKey, { ...previousBoard, name });
      for (const [key, data] of previousLists) {
        if (data === undefined) continue;
        queryClient.setQueryData<InfiniteData<BoardList>>(key, {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === board.id ? { ...item, name } : item,
            ),
          })),
        });
      }
      return { previousBoard, previousLists };
    },
    onError: (error, _variables, context) => {
      if (context?.previousBoard)
        queryClient.setQueryData(boardKey, context.previousBoard);
      for (const [key, data] of context?.previousLists ?? [])
        queryClient.setQueryData(key, data);
      showToast({ title: toUserMessage(error), tone: "danger" });
    },
    onSuccess: (updated) => queryClient.setQueryData(boardKey, updated),
    onSettled: () => queryClient.invalidateQueries({ queryKey: listKey }),
  });
}
