import { useQuery } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { toApiError } from "../../api/errors";
import {
  listRecent,
  removeRecent,
  subscribeRecent,
  type RecentBoard,
} from "../../lib/recent";
import { EmptyState } from "../../ui/EmptyState";
import { BoardCard, BoardCardSkeleton } from "./BoardCard";
import { boardQuery } from "./queries";

const SHOWN = 8;
/** These answers mean the board is gone for this account, so it leaves the list. */
const GONE: Record<string, true> = {
  not_found: true,
  board_not_found: true,
  forbidden: true,
};

export function RecentBoards() {
  const recent = useSyncExternalStore(subscribeRecent, listRecent);
  const shown = recent.slice(0, SHOWN);
  return (
    <section aria-labelledby="recent-heading" className="flex flex-col gap-3">
      <h2 id="recent-heading" className="text-2xl">
        Recent boards
      </h2>
      {shown.length === 0 ? (
        <EmptyState pose="sleep" title="No boards opened yet." />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
          {shown.map((entry) => (
            <RecentBoardCard key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RecentBoardCard({ entry }: { entry: RecentBoard }) {
  const board = useQuery(boardQuery(entry.id));
  const gone = board.isError && GONE[toApiError(board.error).code] === true;
  useEffect(() => {
    if (gone) removeRecent(entry.id);
  }, [gone, entry.id]);

  if (board.data)
    return (
      <BoardCard
        boardId={board.data.id}
        name={board.data.name}
        previewUpdatedAt={board.data.preview_updated_at}
        updatedAt={board.data.updated_at}
      />
    );
  if (gone) return null;
  // Another failure, such as no network, still lets people try the board from its stored name.
  if (board.isError)
    return (
      <BoardCard boardId={entry.id} name={entry.name} previewUpdatedAt={null} />
    );
  return <BoardCardSkeleton label={`Loading ${entry.name}`} />;
}
