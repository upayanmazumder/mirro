import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { createDocStore } from "./docStore";
import {
  castVote,
  clearVoting,
  endVoting,
  readVoting,
  removeVote,
  sessionMap,
  shownVotes,
  startVoting,
} from "./votes";

const A = "user-a";
const B = "user-b";

/** Two docs that exchange updates, like two browsers on one board. */
function pair(): [Y.Doc, Y.Doc] {
  const first = new Y.Doc();
  const second = new Y.Doc();
  first.on("update", (update: Uint8Array) => Y.applyUpdate(second, update));
  second.on("update", (update: Uint8Array) => Y.applyUpdate(first, update));
  return [first, second];
}

describe("dot voting", () => {
  it("caps the votes of a person at the limit of the round", () => {
    const doc = new Y.Doc();
    startVoting(doc, A, 2);
    expect(castVote(doc, B, "n1")).toBe(true);
    expect(castVote(doc, B, "n2")).toBe(true);
    expect(castVote(doc, B, "n3")).toBe(false);
    const snapshot = readVoting(doc, B);
    expect(snapshot.left).toBe(0);
    expect([...snapshot.mine]).toEqual([
      ["n1", 1],
      ["n2", 1],
    ]);
  });

  it("lets a person vote twice for one note and take one vote back", () => {
    const doc = new Y.Doc();
    startVoting(doc, A, 3);
    castVote(doc, A, "n1");
    castVote(doc, A, "n1");
    expect(readVoting(doc, A).mine.get("n1")).toBe(2);
    expect(removeVote(doc, A, "n1")).toBe(true);
    expect(readVoting(doc, A).mine.get("n1")).toBe(1);
    expect(readVoting(doc, A).left).toBe(2);
    expect(removeVote(doc, A, "n2")).toBe(false);
  });

  it("shows only your own votes until the round ends, then everyone's totals", () => {
    const [a, b] = pair();
    startVoting(a, A, 2);
    castVote(a, A, "n1");
    castVote(b, B, "n1");
    castVote(b, B, "n2");
    expect(shownVotes(readVoting(a, A), "n1")).toBe(1);
    expect(shownVotes(readVoting(a, A), "n2")).toBe(0);
    endVoting(a);
    for (const doc of [a, b]) {
      const snapshot = readVoting(doc, A);
      expect(snapshot.voting).toMatchObject({ active: false, revealed: true });
      expect(shownVotes(snapshot, "n1")).toBe(2);
      expect(shownVotes(snapshot, "n2")).toBe(1);
    }
    expect(castVote(a, A, "n3")).toBe(false);
    expect(removeVote(a, A, "n1")).toBe(false);
  });

  it("ignores votes beyond the limit that another client wrote", () => {
    const doc = new Y.Doc();
    startVoting(doc, A, 1);
    castVote(doc, B, "n1");
    const votes = sessionMap(doc).get("votes") as Y.Map<Y.Array<string>>;
    votes.get(B)?.push(["n2", "n3"]);
    expect(readVoting(doc, A).totals.get("n2")).toBeUndefined();
    expect(readVoting(doc, A).totals.get("n1")).toBe(1);
  });

  it("starts a new round without the old votes and clears a round", () => {
    const doc = new Y.Doc();
    startVoting(doc, A, 2);
    castVote(doc, A, "n1");
    endVoting(doc);
    startVoting(doc, A, 4);
    expect(readVoting(doc, A)).toMatchObject({ left: 4 });
    expect(readVoting(doc, A).totals.size).toBe(0);
    clearVoting(doc);
    expect(readVoting(doc, A).voting).toBeNull();
  });

  it("keeps a limit that the doc holds out of range inside 1 to 10", () => {
    const doc = new Y.Doc();
    startVoting(doc, A, 99);
    expect(readVoting(doc, A).voting?.perPerson).toBe(10);
    startVoting(doc, A, 0);
    expect(readVoting(doc, A).voting?.perPerson).toBe(1);
  });
});

describe("a doc store", () => {
  it("keeps its snapshot until the doc changes and tells listeners", () => {
    const doc = new Y.Doc();
    const store = createDocStore([sessionMap(doc)], () => readVoting(doc, A));
    let calls = 0;
    const stop = store.subscribe(() => (calls += 1));
    const first = store.snapshot();
    expect(store.snapshot()).toBe(first);
    startVoting(doc, A, 2);
    expect(calls).toBeGreaterThan(0);
    expect(store.snapshot()).not.toBe(first);
    expect(store.snapshot().voting?.perPerson).toBe(2);
    stop();
  });
});
