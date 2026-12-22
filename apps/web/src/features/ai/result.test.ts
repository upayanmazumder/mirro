import { describe, expect, it } from "vitest";
import { aiResult, createdObjectIds } from "./result";

const notes = new Set(["n1", "n2", "n3", "n4", "s1", "v1", "v2"]);
const isNote = (id: string) => notes.has(id);
const move = (id: string) => [
  { id, field: "x", before: 0, after: 10 },
  { id, field: "y", before: 0, after: 10 },
];

describe("aiResult", () => {
  it("counts the notes that a cluster moved, not the frames it added", () => {
    const result = aiResult(
      {
        id: "job",
        kind: "cluster",
        changeset: {
          created: ["f1", "f2"],
          updated: ["n1", "n2", "n3", "n4"].flatMap(move),
          deleted: [],
        },
      },
      isNote,
    );
    expect(result.message).toBe("Mo grouped your notes: 4 notes changed");
    expect(result.ids).toEqual(["f1", "f2", "n1", "n2", "n3", "n4"]);
  });

  it.each([
    ["diagram", ["r1", "r2", "c1"], "Mo drew a diagram"],
    ["summary", ["frame", "title"], "Mo wrote a summary"],
    [
      "summary",
      ["frame", "title", "s1"],
      "Mo wrote a summary, with 1 action note",
    ],
    [
      "summary",
      ["frame", "title", "s1", "v1"],
      "Mo wrote a summary, with 2 action notes",
    ],
    ["voice", ["v1"], "Mo added 1 note from your recording"],
    ["voice", ["v1", "v2"], "Mo added 2 notes from your recording"],
  ] as const)("describes a %s job", (kind, created, message) => {
    const result = aiResult(
      {
        id: "job",
        kind,
        changeset: { created: [...created], updated: [], deleted: [] },
      },
      isNote,
    );
    expect(result.message).toBe(message);
    expect(result.ids).toEqual(created);
  });

  it("counts the comments that a critique left and outlines nothing", () => {
    const result = aiResult(
      {
        id: "job",
        kind: "critique",
        changeset: { comment_thread_ids: ["t1"] },
      },
      isNote,
    );
    expect(result.message).toBe("Mo left 1 comment");
    expect(result.ids).toEqual([]);
  });
});

describe("createdObjectIds", () => {
  it("lists what a job created and nothing for a critique", () => {
    expect(
      createdObjectIds({ created: ["a", "b"], updated: [], deleted: [] }),
    ).toEqual(["a", "b"]);
    expect(createdObjectIds({ comment_thread_ids: ["t"] })).toEqual([]);
    expect(createdObjectIds(null)).toEqual([]);
  });
});
