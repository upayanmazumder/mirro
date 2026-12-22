import * as Y from "yjs";
import { SESSION_ORIGIN } from "./docStore";

export const REACTIONS = [
  { id: "thumbs_up", emoji: "👍", name: "Thumbs up" },
  { id: "heart", emoji: "❤️", name: "Heart" },
  { id: "tada", emoji: "🎉", name: "Party" },
  { id: "smile", emoji: "🙂", name: "Smile" },
  { id: "thinking", emoji: "🤔", name: "Thinking" },
  { id: "eyes", emoji: "👀", name: "Eyes" },
] as const;

export type ReactionId = (typeof REACTIONS)[number]["id"];

interface ReactionCount {
  reaction: ReactionId;
  count: number;
  mine: boolean;
}

/** The reactions on every object, as counts in the order of REACTIONS. Objects without reactions are absent. */
export type ReactionsSnapshot = ReadonlyMap<string, readonly ReactionCount[]>;

export function reactionsMap(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap("reactions");
}

function people(list: unknown): string[] {
  if (!(list instanceof Y.Array)) return [];
  return (list.toArray() as unknown[]).filter(
    (id): id is string => typeof id === "string",
  );
}

export function readReactions(doc: Y.Doc, userId: string): ReactionsSnapshot {
  const result = new Map<string, ReactionCount[]>();
  for (const [objectId, byReaction] of reactionsMap(doc)) {
    if (!(byReaction instanceof Y.Map)) continue;
    const counts: ReactionCount[] = [];
    for (const { id } of REACTIONS) {
      // A person counts once per reaction, even if two devices added the same one.
      const who = new Set(people(byReaction.get(id)));
      if (who.size > 0)
        counts.push({ reaction: id, count: who.size, mine: who.has(userId) });
    }
    if (counts.length > 0) result.set(objectId, counts);
  }
  return result;
}

/** Adds this person's reaction, or takes it back when it is already there. */
export function toggleReaction(
  doc: Y.Doc,
  userId: string,
  objectId: string,
  reaction: ReactionId,
): void {
  doc.transact(() => {
    const root = reactionsMap(doc);
    let byReaction = root.get(objectId);
    if (!(byReaction instanceof Y.Map)) {
      byReaction = new Y.Map<Y.Array<string>>();
      root.set(objectId, byReaction);
    }
    const map = byReaction as Y.Map<unknown>;
    let list = map.get(reaction);
    if (!(list instanceof Y.Array)) {
      list = new Y.Array<string>();
      map.set(reaction, list);
    }
    const array = list as Y.Array<string>;
    // Remove every copy, so a duplicate from a second device cannot keep the reaction alive.
    let found = false;
    for (let index = array.length - 1; index >= 0; index -= 1)
      if (array.get(index) === userId) {
        array.delete(index, 1);
        found = true;
      }
    if (!found) array.push([userId]);
  }, SESSION_ORIGIN);
}

/**
 * Applies one reaction to several objects for one person.
 * If the person already reacted to all of them, it takes the reaction back. Otherwise it adds it where missing.
 */
export function reactTo(
  doc: Y.Doc,
  userId: string,
  ids: readonly string[],
  reaction: ReactionId,
): void {
  const current = readReactions(doc, userId);
  const has = (id: string) =>
    current
      .get(id)
      ?.some((entry) => entry.reaction === reaction && entry.mine) ?? false;
  const removing = ids.length > 0 && ids.every(has);
  doc.transact(() => {
    for (const id of ids)
      if (removing || !has(id)) toggleReaction(doc, userId, id, reaction);
  }, SESSION_ORIGIN);
}

/** True when this person has the reaction on every object. */
export function reactedToAll(
  snapshot: ReactionsSnapshot,
  ids: readonly string[],
  reaction: ReactionId,
): boolean {
  return (
    ids.length > 0 &&
    ids.every((id) =>
      snapshot
        .get(id)
        ?.some((entry) => entry.reaction === reaction && entry.mine),
    )
  );
}
