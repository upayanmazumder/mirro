import * as Y from "yjs";
import { SESSION_ORIGIN } from "./docStore";

export const MIN_VOTES = 1;
export const MAX_VOTES = 10;
export const DEFAULT_VOTES = 3;

interface VotingState {
  active: boolean;
  /** Votes each person may place. */
  perPerson: number;
  startedBy: string;
  startedAt: number;
  /** True once voting ended, so everyone sees every total. */
  revealed: boolean;
}

/** What the canvas and the panels show about the vote, for one person. */
export interface VotingSnapshot {
  voting: VotingState | null;
  /** The votes this person placed, by object id. */
  mine: ReadonlyMap<string, number>;
  /** The votes of everyone, by object id. Only meaningful once revealed. */
  totals: ReadonlyMap<string, number>;
  /** Votes this person can still place. */
  left: number;
}

const NO_VOTING: VotingSnapshot = {
  voting: null,
  mine: new Map(),
  totals: new Map(),
  left: 0,
};

export function sessionMap(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap("session");
}

function parseVoting(value: unknown): VotingState | null {
  if (typeof value !== "object" || value === null) return null;
  const { active, perPerson, startedBy, startedAt, revealed } = value as Record<
    string,
    unknown
  >;
  if (
    typeof active !== "boolean" ||
    typeof revealed !== "boolean" ||
    typeof startedBy !== "string" ||
    typeof startedAt !== "number" ||
    typeof perPerson !== "number"
  )
    return null;
  return {
    active,
    revealed,
    startedBy,
    startedAt,
    perPerson: Math.min(MAX_VOTES, Math.max(MIN_VOTES, Math.floor(perPerson))),
  };
}

function votesMap(doc: Y.Doc): Y.Map<unknown> | null {
  const votes = sessionMap(doc).get("votes");
  return votes instanceof Y.Map ? (votes as Y.Map<unknown>) : null;
}

/** The ids one person voted for. A person never counts for more than the limit, whatever the doc holds. */
function ballot(votes: Y.Map<unknown>, userId: string, limit: number) {
  const list = votes.get(userId);
  if (!(list instanceof Y.Array)) return [];
  return (list.toArray() as unknown[])
    .filter((id): id is string => typeof id === "string")
    .slice(0, limit);
}

export function readVoting(doc: Y.Doc, userId: string): VotingSnapshot {
  const voting = parseVoting(sessionMap(doc).get("voting"));
  const votes = votesMap(doc);
  if (voting === null || votes === null) return { ...NO_VOTING, voting };
  const totals = new Map<string, number>();
  for (const voter of votes.keys())
    for (const id of ballot(votes, voter, voting.perPerson))
      totals.set(id, (totals.get(id) ?? 0) + 1);
  const mine = new Map<string, number>();
  const own = ballot(votes, userId, voting.perPerson);
  for (const id of own) mine.set(id, (mine.get(id) ?? 0) + 1);
  return { voting, mine, totals, left: voting.perPerson - own.length };
}

/** The count to draw on an object: everyone's once revealed, else this person's own. */
export function shownVotes(snapshot: VotingSnapshot, id: string): number {
  const { voting } = snapshot;
  if (voting === null) return 0;
  return (voting.revealed ? snapshot.totals : snapshot.mine).get(id) ?? 0;
}

/** Starts a round and clears the votes of the last one. */
export function startVoting(
  doc: Y.Doc,
  userId: string,
  perPerson: number,
  now = Date.now(),
): void {
  const limit = Math.min(MAX_VOTES, Math.max(MIN_VOTES, Math.floor(perPerson)));
  doc.transact(() => {
    const session = sessionMap(doc);
    session.set("votes", new Y.Map());
    session.set("voting", {
      active: true,
      perPerson: limit,
      startedBy: userId,
      startedAt: now,
      revealed: false,
    } satisfies VotingState);
  }, SESSION_ORIGIN);
}

/** Stops voting and shows every total. */
export function endVoting(doc: Y.Doc): void {
  const voting = parseVoting(sessionMap(doc).get("voting"));
  if (voting === null || !voting.active) return;
  doc.transact(
    () =>
      sessionMap(doc).set("voting", {
        ...voting,
        active: false,
        revealed: true,
      }),
    SESSION_ORIGIN,
  );
}

/** Removes the round and its votes. */
export function clearVoting(doc: Y.Doc): void {
  doc.transact(() => {
    const session = sessionMap(doc);
    session.delete("votes");
    session.delete("voting");
  }, SESSION_ORIGIN);
}

/** Places one vote. It returns false when voting is off or the person has no votes left. */
export function castVote(doc: Y.Doc, userId: string, id: string): boolean {
  const voting = parseVoting(sessionMap(doc).get("voting"));
  const votes = votesMap(doc);
  if (voting === null || !voting.active || votes === null) return false;
  if (ballot(votes, userId, voting.perPerson).length >= voting.perPerson)
    return false;
  doc.transact(() => {
    let list = votes.get(userId);
    if (!(list instanceof Y.Array)) {
      list = new Y.Array<string>();
      votes.set(userId, list);
    }
    (list as Y.Array<string>).push([id]);
  }, SESSION_ORIGIN);
  return true;
}

/** Takes back one of this person's votes on the object. It returns false when there is none. */
export function removeVote(doc: Y.Doc, userId: string, id: string): boolean {
  const voting = parseVoting(sessionMap(doc).get("voting"));
  const votes = votesMap(doc);
  if (voting === null || !voting.active || votes === null) return false;
  const list = votes.get(userId);
  if (!(list instanceof Y.Array)) return false;
  const index = (list.toArray() as unknown[]).lastIndexOf(id);
  if (index < 0) return false;
  doc.transact(() => list.delete(index, 1), SESSION_ORIGIN);
  return true;
}
