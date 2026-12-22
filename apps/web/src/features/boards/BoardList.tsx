import {
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
  type InfiniteData,
} from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Input, Label, SearchField } from "react-aria-components";
import { toUserMessage } from "../../api/errors";
import type { Board, BoardList as BoardPage } from "../../api/gen";
import { listBoardsInfiniteQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { SelectField } from "../../ui/SelectField";
import { inputClass } from "../../ui/TextField";
import { showToast } from "../../ui/Toasts";
import { BoardCard } from "./BoardCard";
import { BoardCardMenu } from "./BoardCardMenu";
import { NewBoardButton } from "./NewBoardDialog";
import { boardQuery, boardsQuery, type BoardListSearch } from "./queries";

const sorts = [
  { id: "-updated_at", name: "Last edited" },
  { id: "name", name: "Name" },
  { id: "-created_at", name: "Newest" },
] as const;

type BoardListProps = {
  workspaceId: string;
  search: BoardListSearch;
  onSearchChange: (search: BoardListSearch) => void;
  canCreate: boolean;
};

export function BoardList({
  workspaceId,
  search,
  onSearchChange,
  canCreate,
}: BoardListProps) {
  const query = useSuspenseInfiniteQuery(boardsQuery(workspaceId, search));
  const boards = query.data.pages.flatMap((page) => page.items);
  const remove = useBoardDelete(workspaceId);

  return (
    <section aria-labelledby="boards-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="boards-heading" className="text-2xl">
          Boards
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          <SearchField
            defaultValue={search.q ?? ""}
            maxLength={100}
            onSubmit={(q) => onSearchChange({ ...search, q: q || undefined })}
            onClear={() => onSearchChange({ ...search, q: undefined })}
            className="flex flex-col gap-1.5"
          >
            <Label className="font-bold">Search boards</Label>
            <div className="relative">
              <Search
                aria-hidden
                size={16}
                className="text-muted pointer-events-none absolute start-3 top-1/2 -translate-y-1/2"
              />
              <Input className={`${inputClass} min-h-11 w-full ps-9 sm:w-60`} />
            </div>
          </SearchField>
          <SelectField
            label="Sort by"
            items={sorts}
            value={search.sort ?? "-updated_at"}
            onChange={(sort) => onSearchChange({ ...search, sort })}
          />
        </div>
      </div>
      {boards.length === 0 ? (
        search.q ? (
          <p className="text-muted">No boards match “{search.q}”.</p>
        ) : (
          <EmptyState
            pose="sleep"
            title="No boards yet"
            action={
              canCreate ? <NewBoardButton workspaceId={workspaceId} /> : null
            }
          />
        )
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
          {boards.map((board) => (
            <BoardCard
              key={board.id}
              boardId={board.id}
              name={board.name}
              previewUpdatedAt={board.preview_updated_at}
              updatedAt={board.updated_at}
              menu={<BoardCardMenu board={board} onDelete={remove} />}
            />
          ))}
        </ul>
      )}
      {query.hasNextPage ? (
        <Button
          onPress={() => void query.fetchNextPage()}
          isPending={query.isFetchingNextPage}
        >
          Show more boards
        </Button>
      ) : null}
    </section>
  );
}

type Pages = InfiniteData<BoardPage>;

/**
 * Deletes a board at once and offers Undo in a toast, instead of asking first.
 * The card leaves the list before the server answers. A failed delete puts it back.
 */
function useBoardDelete(workspaceId: string) {
  const queryClient = useQueryClient();
  const listKey = listBoardsInfiniteQueryKey({
    path: { workspace_id: workspaceId },
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: listKey });

  // The toast can outlive the page, so both mutations report through toasts instead of page state.
  const restore = useMutation({
    ...mutations.restoreBoard(),
    onSuccess: async (board) => {
      queryClient.setQueryData(boardQuery(board.id).queryKey, board);
      await refresh();
      showToast({
        title: "Board restored",
        description: board.name,
        tone: "success",
      });
    },
    onError: (error) =>
      showToast({
        title: "The board was not restored",
        description: toUserMessage(error),
        tone: "danger",
      }),
  });

  const remove = useMutation({
    ...mutations.deleteBoard(),
    onMutate: async ({ path }) => {
      await queryClient.cancelQueries({ queryKey: listKey });
      const previous = queryClient.getQueriesData<Pages>({ queryKey: listKey });
      queryClient.setQueriesData<Pages>({ queryKey: listKey }, (data) =>
        data === undefined
          ? data
          : {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                items: page.items.filter((item) => item.id !== path.board_id),
              })),
            },
      );
      return { previous };
    },
    onError: (error, _variables, context) => {
      for (const [key, data] of context?.previous ?? [])
        queryClient.setQueryData(key, data);
      showToast({
        title: "The board was not deleted",
        description: toUserMessage(error),
        tone: "danger",
      });
    },
    onSettled: refresh,
  });

  return (board: Board) =>
    remove.mutate(
      { path: { board_id: board.id } },
      {
        onSuccess: () =>
          showToast({
            title: "Board deleted",
            description: board.name,
            action: {
              label: "Undo",
              onAction: () => restore.mutate({ path: { board_id: board.id } }),
            },
          }),
      },
    );
}
