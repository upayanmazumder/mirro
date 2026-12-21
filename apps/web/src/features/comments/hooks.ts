import { objectsMap, readObject, type BoardObject } from "@mirro/board-model";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";
import type * as Y from "yjs";
import { mutations } from "../../api/mutations";
import { membersQuery, threadsQuery } from "./queries";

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

/** Member names for authors. The UI still works when the member list fails. */
export function useMemberNames(boardId: string) {
  const members = useInfiniteQuery(membersQuery(boardId));
  const names = new Map(
    (members.data?.pages ?? [])
      .flatMap((page) => page.items)
      .map(({ user }) => [user.id, user.name]),
  );
  return (userId: string) => names.get(userId) ?? "A board member";
}

/** The comment mutations. Each one refetches the threads when it settles. */
export function useThreadMutations(boardId: string) {
  const queryClient = useQueryClient();
  const onSettled = () =>
    queryClient.invalidateQueries({
      queryKey: threadsQuery(boardId).queryKey,
    });
  return {
    createThread: useMutation({ ...mutations.createThread(), onSettled }),
    updateThread: useMutation({ ...mutations.updateThread(), onSettled }),
    createComment: useMutation({ ...mutations.createComment(), onSettled }),
    updateComment: useMutation({ ...mutations.updateComment(), onSettled }),
    deleteComment: useMutation({ ...mutations.deleteComment(), onSettled }),
  };
}
