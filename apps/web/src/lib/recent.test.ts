import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listRecent,
  recordRecent,
  removeRecent,
  subscribeRecent,
} from "./recent";

const board = (n: number) => ({
  id: `board-${n}`,
  name: `Board ${n}`,
  workspaceId: "workspace-1",
});

describe("recent boards", () => {
  beforeEach(() => localStorage.clear());

  it("lists the newest board first and keeps one entry per board", () => {
    recordRecent(board(1));
    recordRecent(board(2));
    recordRecent({ ...board(1), name: "Renamed" });
    expect(listRecent()).toEqual([{ ...board(1), name: "Renamed" }, board(2)]);
  });

  it("keeps the 20 newest boards", () => {
    for (let n = 1; n <= 25; n += 1) recordRecent(board(n));
    const ids = listRecent().map((entry) => entry.id);
    expect(ids).toHaveLength(20);
    expect(ids[0]).toBe("board-25");
    expect(ids.at(-1)).toBe("board-6");
  });

  it("removes a board and tells subscribers", () => {
    recordRecent(board(1));
    recordRecent(board(2));
    const listener = vi.fn();
    const stop = subscribeRecent(listener);
    removeRecent("board-1");
    expect(listRecent()).toEqual([board(2)]);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    removeRecent("board-2");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("returns the same list until it changes and ignores damaged storage", () => {
    recordRecent(board(1));
    expect(listRecent()).toBe(listRecent());
    localStorage.setItem("mirro.recent", "{not json");
    expect(listRecent()).toEqual([]);
    localStorage.setItem(
      "mirro.recent",
      JSON.stringify([board(3), { id: 4 }, null]),
    );
    expect(listRecent()).toEqual([board(3)]);
  });
});
