import type { BoardObject } from "@mirro/board-model";
import { useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { Disclosure, DisclosurePanel, Heading } from "react-aria-components";
import type * as Y from "yjs";
import { toUserMessage } from "../../api/errors";
import type { CommentAuthor, Thread } from "../../api/gen";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import { Switch } from "../../ui/Switch";
import { SelectField } from "../../ui/SelectField";
import { SkeletonRows } from "../../ui/Skeleton";
import { CommentComposer } from "./CommentComposer";
import { useBoardObjects, useThreadMutations } from "./hooks";
import { threadsQuery } from "./queries";
import { anchorFor, groupThreads, objectLabel } from "./threads";
import { CommentBody, ThreadView } from "./ThreadView";

export type CommentsPanelProps = {
  boardId: string;
  user: CommentAuthor;
  canComment: boolean;
  /** The board document. Without it every thread shows as on the board. */
  doc: Y.Doc | null;
};

export function CommentsPanel(props: CommentsPanelProps) {
  return (
    <Suspense
      fallback={
        <SkeletonRows
          label="Loading the comments."
          count={3}
          rowClassName="rounded-card h-20"
        />
      }
    >
      <Threads {...props} />
    </Suspense>
  );
}

const BOARD = "board";

function Threads({ boardId, user, canComment, doc }: CommentsPanelProps) {
  const query = useSuspenseInfiniteQuery(threadsQuery(boardId));
  const objects = useBoardObjects(doc);
  const [showResolved, setShowResolved] = useState(false);
  const threads = query.data.pages
    .flatMap((page) => page.items)
    .filter((thread) => showResolved || thread.resolved_at === null);
  const groups = groupThreads(threads, objects, doc !== null);
  const sections = [
    { title: "On objects", threads: groups.onObjects },
    { title: "On the board", threads: groups.onBoard },
    { title: "Detached comments", threads: groups.detached },
  ].filter((section) => section.threads.length > 0);

  return (
    <div className="flex flex-col gap-4">
      {canComment ? (
        <NewThread boardId={boardId} user={user} objects={objects} />
      ) : (
        <p>You can read comments on this board but not add them.</p>
      )}
      <Switch
        label="Show resolved threads"
        isSelected={showResolved}
        onChange={setShowResolved}
      />
      {sections.length === 0 ? <p>This board has no comment threads.</p> : null}
      {sections.map((section) => (
        <section key={section.title} className="flex flex-col gap-2">
          <h3 className="font-bold">{section.title}</h3>
          {section.title === "Detached comments" ? (
            <p className="text-sm">
              Someone deleted the object of these threads.
            </p>
          ) : null}
          <ul className="flex flex-col gap-2" aria-label={section.title}>
            {section.threads.map((thread) => (
              <ThreadItem
                key={thread.id}
                boardId={boardId}
                thread={thread}
                user={user}
                canComment={canComment}
                target={
                  thread.object_id === null
                    ? null
                    : objects.get(thread.object_id)
                }
              />
            ))}
          </ul>
        </section>
      ))}
      {query.hasNextPage ? (
        <Button
          onPress={() => void query.fetchNextPage()}
          isPending={query.isFetchingNextPage}
        >
          Show more threads
        </Button>
      ) : null}
    </div>
  );
}

function ThreadItem({
  boardId,
  thread,
  user,
  canComment,
  target,
}: {
  boardId: string;
  thread: Thread;
  user: CommentAuthor;
  canComment: boolean;
  target: BoardObject | null | undefined;
}) {
  const first = thread.comments[0];
  const replies = thread.comments.length - 1;
  return (
    <li>
      <Disclosure className="rounded-control border-line border">
        <Heading>
          <Button
            slot="trigger"
            variant="quiet"
            className="w-full flex-col items-start! p-2 text-start font-normal"
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              <span aria-hidden>
                <Avatar user={thread.author} size={24} />
              </span>
              <span>
                {thread.author.name}
                {target ? ` on ${objectLabel(target)}` : ""}
                {thread.resolved_at ? " · Resolved" : ""}
              </span>
            </span>
            {first && first.deleted_at === null ? (
              <CommentBody body={first.body} />
            ) : null}
            <span className="text-sm">
              {replies === 1 ? "1 reply" : `${replies} replies`}
            </span>
          </Button>
        </Heading>
        <DisclosurePanel className="border-line border-t p-2">
          <ThreadView
            boardId={boardId}
            thread={thread}
            user={user}
            canComment={canComment}
          />
        </DisclosurePanel>
      </Disclosure>
    </li>
  );
}

function NewThread({
  boardId,
  user,
  objects,
}: {
  boardId: string;
  user: CommentAuthor;
  objects: ReadonlyMap<string, BoardObject>;
}) {
  const [target, setTarget] = useState<string>(BOARD);
  const { createThread } = useThreadMutations(boardId, user);
  const items = [
    { id: BOARD, name: "The board" },
    ...[...objects.values()].map((object) => ({
      id: object.id,
      name: objectLabel(object),
    })),
  ];
  const object = target === BOARD ? undefined : objects.get(target);

  return (
    <div className="flex flex-col gap-2">
      <SelectField
        label="Comment on"
        items={items}
        value={object ? target : BOARD}
        onChange={setTarget}
      />
      <CommentComposer
        boardId={boardId}
        label="New comment"
        submitLabel="Add comment"
        isPending={createThread.isPending}
        onSubmit={(body) =>
          createThread
            .mutateAsync({
              path: { board_id: boardId },
              body: {
                object_id: object?.id ?? null,
                ...anchorFor(object),
                body,
              },
            })
            .then(
              () => true,
              () => false,
            )
        }
      />
      <FormError
        message={createThread.error ? toUserMessage(createThread.error) : null}
      />
    </div>
  );
}
