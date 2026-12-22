import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { loadBoardPreview } from "../../api/client";
import { relativeTime } from "../../lib/relativeTime";
import { Link } from "../../ui/Link";
import { Skeleton } from "../../ui/Skeleton";

/** The paper and dot grid of an empty board, shown until a board has a preview. */
const PAPER =
  "bg-paper bg-[radial-gradient(var(--color-dot)_1.2px,transparent_1.4px)] bg-size-[16px_16px]";

type BoardCardProps = {
  boardId: string;
  name: string;
  previewUpdatedAt: string | null;
  /** Shows "Edited 5 minutes ago" under the name. */
  updatedAt?: string;
  /** A menu button for the board. It sits above the link that covers the card. */
  menu?: ReactNode;
};

/** One board as a list item: its preview, its name as the link, and the last edit time. */
export function BoardCard({
  boardId,
  name,
  previewUpdatedAt,
  updatedAt,
  menu,
}: BoardCardProps) {
  return (
    <li className="rounded-card border-line bg-surface shadow-paper hover:border-muted relative flex flex-col overflow-hidden border transition-colors duration-(--dur-fast)">
      <BoardPreview boardId={boardId} updatedAt={previewUpdatedAt} />
      <div className="flex items-start gap-2 p-3">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* The link covers the whole card, so the preview opens the board too. */}
          <Link
            to="/b/$boardId"
            params={{ boardId }}
            className="after:rounded-card focus-visible:after:ring-accent truncate font-bold outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset"
          >
            {name}
          </Link>
          {updatedAt === undefined ? null : (
            <span className="text-muted text-sm">
              Edited {relativeTime(updatedAt)}
            </span>
          )}
        </div>
        {menu === undefined ? null : <div className="relative">{menu}</div>}
      </div>
    </li>
  );
}

function BoardPreview({
  boardId,
  updatedAt,
}: {
  boardId: string;
  updatedAt: string | null;
}) {
  // The upload time is part of the key, so a new preview loads as soon as the board list shows it.
  const preview = useQuery({
    queryKey: ["board-preview", boardId, updatedAt],
    queryFn: () => loadBoardPreview(boardId),
    enabled: updatedAt !== null,
    staleTime: Infinity,
    retry: false,
  });
  const blob = preview.data;
  return (
    <div className={`border-line aspect-[16/10] border-b ${PAPER}`}>
      {blob === undefined ? null : (
        <img
          alt=""
          className="size-full object-cover"
          // The image keeps its pixels after the URL is revoked, so the URL lives only as long as this element.
          ref={(image) => {
            if (image === null) return;
            const url = URL.createObjectURL(blob);
            image.src = url;
            return () => URL.revokeObjectURL(url);
          }}
        />
      )}
    </div>
  );
}

/**
 * A card-sized placeholder while a board loads, so the grid does not shift.
 * Inside a loading page, the page names what loads, so the card needs no label.
 */
export function BoardCardSkeleton({ label }: { label?: string }) {
  return (
    <li className="rounded-card border-line bg-surface flex flex-col overflow-hidden border">
      {label === undefined ? null : <span className="sr-only">{label}</span>}
      <Skeleton className="aspect-[16/10]" />
      <span className="flex flex-col gap-2 p-3">
        <Skeleton className="h-4 w-2/3 rounded" />
        <Skeleton className="h-3.5 w-1/3 rounded" />
      </span>
    </li>
  );
}

/** A grid of card placeholders with the column rule of the grid it stands in for. */
export function BoardGridSkeleton({
  count,
  columns,
}: {
  count: number;
  columns: string;
}) {
  return (
    <ul aria-hidden className={`grid gap-4 ${columns}`}>
      {Array.from({ length: count }, (_, index) => (
        <BoardCardSkeleton key={index} />
      ))}
    </ul>
  );
}
