import {
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
} from "@tanstack/react-query";
import { useState } from "react";
import {
  DialogTrigger,
  Input,
  Label,
  SearchField,
} from "react-aria-components";
import { toUserMessage } from "../../api/errors";
import type { Board } from "../../api/gen";
import { listBoardsInfiniteQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { FormError } from "../../ui/FormError";
import { Link } from "../../ui/Link";
import { SelectField } from "../../ui/SelectField";
import { inputClass } from "../../ui/TextField";
import { boardsQuery, type BoardListSearch } from "./queries";

const sorts = [
  { id: "-updated_at", name: "Last updated" },
  { id: "name", name: "Name" },
  { id: "-created_at", name: "Newest" },
] as const;

type BoardListProps = {
  workspaceId: string;
  search: BoardListSearch;
  onSearchChange: (search: BoardListSearch) => void;
};

export function BoardList({
  workspaceId,
  search,
  onSearchChange,
}: BoardListProps) {
  const query = useSuspenseInfiniteQuery(boardsQuery(workspaceId, search));
  const boards = query.data.pages.flatMap((page) => page.items);

  return (
    <section aria-labelledby="boards-heading" className="flex flex-col gap-3">
      <h2 id="boards-heading" className="text-xl">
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
          <Input className={`${inputClass} min-h-11`} />
        </SearchField>
        <SelectField
          label="Sort by"
          items={sorts}
          value={search.sort ?? "-updated_at"}
          onChange={(sort) => onSearchChange({ ...search, sort })}
        />
      </div>
      {boards.length === 0 ? (
        <p>
          {search.q
            ? "No boards match your search."
            : "This workspace has no boards. Create one to start."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {boards.map((board) => (
            <BoardRow key={board.id} board={board} workspaceId={workspaceId} />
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

function BoardRow({
  board,
  workspaceId,
}: {
  board: Board;
  workspaceId: string;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation({
    ...mutations.deleteBoard(),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: listBoardsInfiniteQueryKey({
          path: { workspace_id: workspaceId },
        }),
      }),
    onError: (failure) => setError(toUserMessage(failure)),
  });

  return (
    <li className="rounded-control border-line bg-surface flex flex-col gap-1 border p-3">
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/b/$boardId"
          params={{ boardId: board.id }}
          className="font-bold"
        >
          {board.name}
        </Link>
        {board.capabilities.includes("board.delete") ? (
          <DialogTrigger>
            <Button variant="quiet">Delete {board.name}</Button>
            <Dialog title="Delete this board?">
              {({ close }) => (
                <>
                  <p>
                    Everyone loses access to {board.name}. You cannot undo this
                    action.
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button onPress={close}>Cancel</Button>
                    <Button
                      variant="danger"
                      isPending={remove.isPending}
                      onPress={() =>
                        remove.mutate(
                          { path: { board_id: board.id } },
                          { onSettled: close },
                        )
                      }
                    >
                      Delete board
                    </Button>
                  </div>
                </>
              )}
            </Dialog>
          </DialogTrigger>
        ) : null}
      </div>
      <FormError message={error} />
    </li>
  );
}
