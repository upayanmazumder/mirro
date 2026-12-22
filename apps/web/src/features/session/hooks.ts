import type { BoardObject } from "@mirro/board-model";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import type * as Y from "yjs";
import { chipsExtent } from "./chips-layout";
import { createDocStore, type DocStore } from "./docStore";
import {
  readReactions,
  reactionsMap,
  type ReactionsSnapshot,
} from "./reactions";
import { readTimer, type TimerState } from "./timer";
import {
  castVote,
  readVoting,
  removeVote,
  sessionMap,
  shownVotes,
  type VotingSnapshot,
} from "./votes";

const votingStore = (doc: Y.Doc, userId: string): DocStore<VotingSnapshot> =>
  createDocStore([sessionMap(doc)], () => readVoting(doc, userId));

const timerStore = (doc: Y.Doc): DocStore<TimerState | null> =>
  createDocStore([sessionMap(doc)], () => readTimer(doc));

const reactionsStore = (
  doc: Y.Doc,
  userId: string,
): DocStore<ReactionsSnapshot> =>
  createDocStore([reactionsMap(doc)], () => readReactions(doc, userId));

/** The dot voting round of the board and this person's votes. */
export function useVoting(doc: Y.Doc, userId: string): VotingSnapshot {
  const store = useMemo(() => votingStore(doc, userId), [doc, userId]);
  return useSyncExternalStore(store.subscribe, store.snapshot);
}

/** The shared timer, or null when none runs. Pair it with `countdown` to read the time left. */
export function useTimer(doc: Y.Doc): TimerState | null {
  const store = useMemo(() => timerStore(doc), [doc]);
  return useSyncExternalStore(store.subscribe, store.snapshot);
}

/** The reactions on each object. */
export function useObjectReactions(
  doc: Y.Doc,
  userId: string,
): ReactionsSnapshot {
  const store = useMemo(() => reactionsStore(doc, userId), [doc, userId]);
  return useSyncExternalStore(store.subscribe, store.snapshot);
}

/**
 * The vote state in the shape that the canvas and the Objects panel read (see canvas/vote-state.ts).
 * Without `canVote` it only shows votes.
 */
export function useVoteState(doc: Y.Doc, userId: string, canVote: boolean) {
  const snapshot = useVoting(doc, userId);
  return useMemo(
    () => ({
      active: snapshot.voting?.active ?? false,
      revealed: snapshot.voting?.revealed ?? false,
      count: (id: string) => shownVotes(snapshot, id),
      cast: (id: string, remove: boolean) =>
        canVote &&
        (remove ? removeVote(doc, userId, id) : castVote(doc, userId, id)),
    }),
    [canVote, doc, snapshot, userId],
  );
}

/**
 * How far the reaction chips of a note reach below it on screen, for the selection toolbar to stay clear of them.
 * It gives 0 for objects without chips.
 */
export function useChipsReserve(doc: Y.Doc, userId: string) {
  const reactions = useObjectReactions(doc, userId);
  return useCallback(
    (object: BoardObject, zoom: number) =>
      object.type === "sticky"
        ? chipsExtent(
            reactions.get(object.id)?.length ?? 0,
            object.w * zoom,
            zoom,
          )
        : 0,
    [reactions],
  );
}
