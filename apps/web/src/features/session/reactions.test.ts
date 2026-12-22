import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  reactTo,
  reactedToAll,
  readReactions,
  reactionsMap,
  toggleReaction,
} from "./reactions";

describe("sticky reactions", () => {
  it("adds a reaction and takes it back with a second toggle", () => {
    const doc = new Y.Doc();
    toggleReaction(doc, "a", "n1", "heart");
    expect(readReactions(doc, "a").get("n1")).toEqual([
      { reaction: "heart", count: 1, mine: true },
    ]);
    toggleReaction(doc, "a", "n1", "heart");
    expect(readReactions(doc, "a").has("n1")).toBe(false);
  });

  it("counts each person once, in the order of the six reactions, and marks your own", () => {
    const doc = new Y.Doc();
    toggleReaction(doc, "a", "n1", "eyes");
    toggleReaction(doc, "b", "n1", "eyes");
    toggleReaction(doc, "b", "n1", "thumbs_up");
    expect(readReactions(doc, "a").get("n1")).toEqual([
      { reaction: "thumbs_up", count: 1, mine: false },
      { reaction: "eyes", count: 2, mine: true },
    ]);
  });

  it("counts a person once when two devices added the same reaction", () => {
    const doc = new Y.Doc();
    toggleReaction(doc, "a", "n1", "tada");
    const list = (reactionsMap(doc).get("n1") as Y.Map<Y.Array<string>>).get(
      "tada",
    );
    list?.push(["a"]);
    expect(readReactions(doc, "a").get("n1")?.[0]?.count).toBe(1);
    toggleReaction(doc, "a", "n1", "tada");
    expect(readReactions(doc, "a").has("n1")).toBe(false);
  });

  it("reacts to several notes at once and removes only when all have it", () => {
    const doc = new Y.Doc();
    toggleReaction(doc, "a", "n1", "smile");
    reactTo(doc, "a", ["n1", "n2"], "smile");
    expect(reactedToAll(readReactions(doc, "a"), ["n1", "n2"], "smile")).toBe(
      true,
    );
    expect(readReactions(doc, "a").get("n1")?.[0]?.count).toBe(1);
    reactTo(doc, "a", ["n1", "n2"], "smile");
    expect(readReactions(doc, "a").size).toBe(0);
  });
});
