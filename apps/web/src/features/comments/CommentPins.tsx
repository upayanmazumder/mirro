import { useInfiniteQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { Dialog, DialogTrigger, Popover } from "react-aria-components";
import type * as Y from "yjs";
import { Button } from "../../ui/Button";
import { toScreen, type OverlayCamera } from "../presence/camera";
import { useBoardObjects, useMemberNames } from "./hooks";
import { threadsQuery } from "./queries";
import { groupThreads } from "./threads";
import { ThreadView } from "./ThreadView";

type CommentPinsProps = {
  boardId: string;
  userId: string;
  canComment: boolean;
  doc: Y.Doc | null;
  camera: OverlayCamera;
};

/** Shows a pin for each open thread. A detached thread has no object, so it shows only in the panel. */
export function CommentPins({
  boardId,
  userId,
  canComment,
  doc,
  camera,
}: CommentPinsProps) {
  const query = useInfiniteQuery(threadsQuery(boardId));
  const objects = useBoardObjects(doc);
  const nameOf = useMemberNames(boardId);
  const open = (query.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((thread) => thread.resolved_at === null);
  const { onObjects, onBoard } = groupThreads(open, objects, doc !== null);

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
        const count = thread.comments.length;
        return (
          <li
            key={thread.id}
            className="pointer-events-auto absolute -translate-x-1/2 -translate-y-full"
            style={{ left: point.x, top: point.y }}
          >
            <DialogTrigger>
              <Button
                variant="primary"
                className="rounded-full! px-2"
                aria-label={`Comment thread by ${nameOf(thread.created_by)}, ${count === 1 ? "1 comment" : `${count} comments`}`}
              >
                <MessageCircle aria-hidden size={16} />
                {count}
              </Button>
              <Popover className="rounded-control border-grid bg-rail text-ink w-80 border p-3 shadow-lg">
                <Dialog aria-label="Comment thread" className="outline-none">
                  <ThreadView
                    boardId={boardId}
                    thread={thread}
                    userId={userId}
                    canComment={canComment}
                  />
                </Dialog>
              </Popover>
            </DialogTrigger>
          </li>
        );
      })}
    </ul>
  );
}
