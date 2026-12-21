import { describe, expect, it } from "vitest";

import { parseChangeset } from "./changeset";

describe("parseChangeset", () => {
  it("accepts an object changeset", () => {
    const changeset = {
      created: ["a"],
      updated: [{ id: "b", field: "x", before: 1, after: 2 }],
      deleted: [{ id: "c", type: "sticky", x: 0, y: 0, w: 1, h: 1, text: "" }],
    };
    expect(parseChangeset(changeset)).toEqual(changeset);
  });

  it("accepts a comment changeset", () => {
    expect(parseChangeset({ comment_thread_ids: ["t1"] })).toEqual({
      comment_thread_ids: ["t1"],
    });
  });

  it("rejects other shapes", () => {
    expect(parseChangeset(null)).toBeNull();
    expect(parseChangeset([])).toBeNull();
    expect(
      parseChangeset({
        created: ["a"],
        updated: [{ id: "b", field: "color", before: 1, after: 2 }],
        deleted: [],
      }),
    ).toBeNull();
    expect(
      parseChangeset({
        created: ["a"],
        updated: [{ id: "b", field: "x" }],
        deleted: [],
      }),
    ).toBeNull();
    expect(
      parseChangeset({
        created: [],
        updated: [],
        deleted: [{ id: "c", type: "star" }],
      }),
    ).toBeNull();
    expect(
      parseChangeset({ created: [1], updated: [], deleted: [] }),
    ).toBeNull();
  });
});
