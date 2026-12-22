import { objectsMap, readObject, type BoardObject } from "@mirro/board-model";
import {
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";
import type * as Y from "yjs";
import type { Comment, CommentAuthor, Thread, ThreadList } from "../../api/gen";
import { mutations } from "../../api/mutations";
import { threadsQuery } from "./queries";

const NO_OBJECTS: ReadonlyMap<string, BoardObject> = new Map();

function readAll(doc: Y.Doc) {
  const objects = new Map<string, BoardObject>();
  for (const [id, map] of objectsMap(doc)) {
    const object = readObject(map);
    if (object !== null) objects.set(id, object);
  }
  return objects;
}

/**
 * The board objects by id. It updates when an object is added or deleted, not on every move,
 * because comments only need to know which objects exist.
 */
export function useBoardObjects(
  doc: Y.Doc | null,
): ReadonlyMap<string, BoardObject> {
  const store = useMemo(() => {
    if (doc === null) return null;
    let objects = readAll(doc);
    return {
      get: () => objects,
      subscribe: (notify: () => void) => {
        const map = objectsMap(doc);
        const onChange = () => {
          objects = readAll(doc);
          notify();
        };
        map.observe(onChange);
        onChange();
        return () => map.unobserve(onChange);
      },
    };
  }, [doc]);
  return useSyncExternalStore(
    store?.subscribe ?? noSubscribe,
    store?.get ?? noObjects,
  );
}

const noSubscribe = () => () => undefined;
const noObjects = () => NO_OBJECTS;

/** A thread or reply that the server has not saved yet. It has no actions until the real one replaces it. */
const TEMP_PREFIX = "pending-";

export function isPending(id: string): boolean {
  return id.startsWith(TEMP_PREFIX);
}

type Threads<P> = InfiniteData<ThreadList, P>;

/** The cached threads with one thread changed. */
function withThread<P>(
  data: Threads<P>,
  threadId: string,
  change: (thread: Thread) => Thread,
): Threads<P> {
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((thread) =>
        thread.id === threadId ? change(thread) : thread,
      ),
    })),
  };
}

/** A reply as the thread shows it before the server answers. */
function pendingComment(
  threadId: string,
  author: CommentAuthor,
  body: string,
  now = new Date(),
): Comment {
  return {
    id: `${TEMP_PREFIX}${crypto.randomUUID()}`,
    thread_id: threadId,
    author_id: author.id,
    author: { id: author.id, name: author.name, avatar_url: author.avatar_url },
    body,
    mentions: [],
    reactions: [],
    created_at: now.toISOString(),
    edited_at: null,
    deleted_at: null,
  };
}

/**
 * The comment mutations. Each one refetches the threads when it settles.
 * Resolving and, with an author, replying change the cached threads at once and roll back on failure.
 * Without an author a reply shows once the server saves it.
 */
export function useThreadMutations(boardId: string, author?: CommentAuthor) {
  const queryClient = useQueryClient();
  const { queryKey } = threadsQuery(boardId);
  const onSettled = () => queryClient.invalidateQueries({ queryKey });
  // Each change returns a way back, so a failure restores the threads from before it.
  const optimistic = async (change: <P>(data: Threads<P>) => Threads<P>) => {
    await queryClient.cancelQueries({ queryKey });
    const previous = queryClient.getQueryData(queryKey);
    if (previous !== undefined)
      queryClient.setQueryData(queryKey, change(previous));
    return { restore: () => queryClient.setQueryData(queryKey, previous) };
  };
  const rollback = (
    _error: unknown,
    _variables: unknown,
    context: { restore: () => void } | undefined,
  ) => context?.restore();
  return {
    createThread: useMutation({
      ...mutations.createThread(),
      onMutate: ({ path, body }) =>
        optimistic((data) => {
          const [first, ...rest] = data.pages;
          if (author === undefined || first === undefined) return data;
          const id = `${TEMP_PREFIX}${crypto.randomUUID()}`;
          const thread: Thread = {
            id,
            board_id: path.board_id,
            object_id: body.object_id ?? null,
            anchor_x: body.anchor_x,
            anchor_y: body.anchor_y,
            resolved_at: null,
            created_by: author.id,
            author: {
              id: author.id,
              name: author.name,
              avatar_url: author.avatar_url,
            },
            created_at: new Date().toISOString(),
            comments: [pendingComment(id, author, body.body)],
          };
          return {
            ...data,
            pages: [{ ...first, items: [thread, ...first.items] }, ...rest],
          };
        }),
      onError: rollback,
      onSettled,
    }),
    updateThread: useMutation({
      ...mutations.updateThread(),
      onMutate: ({ path, body }) =>
        optimistic((data) =>
          withThread(data, path.thread_id, (thread) => ({
            ...thread,
            resolved_at: body.resolved ? new Date().toISOString() : null,
          })),
        ),
      onError: rollback,
      onSettled,
    }),
    createComment: useMutation({
      ...mutations.createComment(),
      onMutate: ({ path, body }) =>
        optimistic((data) =>
          author === undefined
            ? data
            : withThread(data, path.thread_id, (thread) => ({
                ...thread,
                comments: [
                  ...thread.comments,
                  pendingComment(path.thread_id, author, body.body),
                ],
              })),
        ),
      onError: rollback,
      onSettled,
    }),
    updateComment: useMutation({ ...mutations.updateComment(), onSettled }),
    deleteComment: useMutation({ ...mutations.deleteComment(), onSettled }),
  };
}
