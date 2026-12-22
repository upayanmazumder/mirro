import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Dialog, DialogTrigger, Popover } from "react-aria-components";
import type * as Y from "yjs";
import type { CommentAuthor, Thread } from "../../api/gen";
import { Avatar } from "../../ui/Avatar";
import { toScreen, type OverlayCamera } from "../presence/camera";
import { useBoardObjects } from "./hooks";
import { threadsQuery } from "./queries";
import { groupThreads } from "./threads";
import { ThreadView } from "./ThreadView";
import "./pins.css";

type CommentPinsProps = {
  boardId: string;
  user: CommentAuthor;
  canComment: boolean;
  doc: Y.Doc | null;
  camera: OverlayCamera;
};

/**
 * Shows a pin for each thread at its anchor. Resolved threads stay as faded pins with a check.
 * A detached thread has no object, so it shows only in the panel.
 */
export function CommentPins({
  boardId,
  user,
  canComment,
  doc,
  camera,
}: CommentPinsProps) {
  const query = useInfiniteQuery(threadsQuery(boardId));
  const objects = useBoardObjects(doc);
  const threads = (query.data?.pages ?? []).flatMap((page) => page.items);
  const { onObjects, onBoard } = groupThreads(threads, objects, doc !== null);

  return (
    <ul
      aria-label="Comment pins"
      className="pointer-events-none absolute inset-0"
    >
      {[...onObjects, ...onBoard].map((thread) => {
        const point = toScreen(camera, {
          x: thread.anchor_x,
          y: thread.anchor_y,
        });
        return (
          <li
            key={thread.id}
            className="pointer-events-auto absolute -translate-y-full"
            style={{ left: point.x, top: point.y }}
          >
            <Pin
              boardId={boardId}
              thread={thread}
              user={user}
              canComment={canComment}
            />
          </li>
        );
      })}
    </ul>
  );
}

function Pin({
  boardId,
  thread,
  user,
  canComment,
}: {
  boardId: string;
  thread: Thread;
  user: CommentAuthor;
  canComment: boolean;
}) {
  const count = thread.comments.length;
  const resolved = thread.resolved_at !== null;
  // Only a resolve seen while the pin shows draws the check, so loading a board stays still.
  const [startedResolved] = useState(resolved);
  const author = thread.comments[0]?.author ?? thread.author;
  const comments = count === 1 ? "1 comment" : `${count} comments`;

  return (
    <DialogTrigger>
      <Button
        aria-label={`Comment thread by ${thread.author.name}, ${comments}${resolved ? ", resolved" : ""}`}
        className={`pressed:scale-95 shadow-float relative grid size-8 place-items-center rounded-full rounded-bl-none bg-white transition-[opacity,transform] duration-(--dur) ${resolved ? "hovered:opacity-100 opacity-50 focus-visible:opacity-100" : ""}`}
      >
        <Avatar user={author} size={24} />
        {count > 1 ? (
          <span
            aria-hidden
            className="bg-ink text-surface absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs font-bold tabular-nums"
          >
            {count}
          </span>
        ) : null}
        {resolved ? (
          <span
            aria-hidden
            className="bg-success absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full text-white"
          >
            <svg viewBox="0 0 12 12" className="size-3" fill="none">
              <path
                d="M2.5 6.2 L5 8.6 L9.5 3.6"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={1}
                className={startedResolved ? undefined : "pin-check-draw"}
              />
            </svg>
          </span>
        ) : null}
      </Button>
      <Popover
        placement="right top"
        offset={8}
        className="rounded-card border-line bg-surface text-ink shadow-float motion-pop max-h-[min(var(--visual-viewport-height),32rem)] w-80 overflow-auto border p-4"
      >
        <Dialog aria-label="Comment thread" className="outline-none">
          <ThreadView
            boardId={boardId}
            thread={thread}
            user={user}
            canComment={canComment}
          />
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
