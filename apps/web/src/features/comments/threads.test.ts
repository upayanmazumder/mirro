import type { BoardObject } from "@mirro/board-model";
import { describe, expect, it } from "vitest";
import type { Thread } from "../../api/gen";
import { anchorFor, groupThreads, objectLabel } from "./threads";

const thread = (id: string, objectId: string | null): Thread => ({
  id,
  board_id: "board",
  object_id: objectId,
  anchor_x: 0,
  anchor_y: 0,
  resolved_at: null,
  created_by: "user",
  author: { id: "user", name: "User", avatar_url: null },
  created_at: "2026-12-21T10:00:00Z",
  comments: [],
});

const sticky = {
  id: "sticky",
  type: "sticky",
  x: 10,
  y: 20,
  w: 100,
  h: 50,
  text: "  Ship it  ",
} as BoardObject;

describe("threads", () => {
  it("puts threads on objects, on the board, or in detached comments", () => {
    const threads = [
      thread("a", "sticky"),
      thread("b", null),
      thread("c", "deleted"),
    ];
    const groups = groupThreads(threads, new Map([["sticky", sticky]]), true);
    expect(groups.onObjects.map(({ id }) => id)).toEqual(["a"]);
    expect(groups.onBoard.map(({ id }) => id)).toEqual(["b"]);
    expect(groups.detached.map(({ id }) => id)).toEqual(["c"]);
  });

  it("detaches nothing before the board document is open", () => {
    const groups = groupThreads([thread("c", "deleted")], new Map(), false);
    expect(groups.onObjects).toHaveLength(1);
    expect(groups.detached).toEqual([]);
  });

  it("anchors a pin at the top-right corner of its object", () => {
    expect(anchorFor(sticky)).toEqual({ anchor_x: 110, anchor_y: 20 });
    expect(anchorFor(undefined)).toEqual({ anchor_x: 0, anchor_y: 0 });
  });

  it("labels an object by its type and trimmed text", () => {
    expect(objectLabel(sticky)).toBe("Sticky: Ship it");
    expect(objectLabel({ ...sticky, text: "" })).toBe("Sticky");
  });
});
