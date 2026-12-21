import { compareZ } from "@mirro/board-model";
import { describe, expect, it } from "vitest";
import { keysOnTop, lower, raise } from "./stacking";

const objects = [
  { id: "a", z: "a0" },
  { id: "b", z: "a1" },
  { id: "c", z: "a2" },
  { id: "d", z: "a3" },
];

function order(changes: Map<string, string>): string[] {
  return objects
    .map((object) => ({ ...object, z: changes.get(object.id) ?? object.z }))
    .sort(compareZ)
    .map((object) => object.id);
}

describe("z order", () => {
  it("raises the selection above the next object", () => {
    expect(order(raise(objects, new Set(["a"])))).toEqual(["b", "a", "c", "d"]);
    expect(order(raise(objects, new Set(["a", "c"])))).toEqual([
      "b",
      "d",
      "a",
      "c",
    ]);
  });

  it("lowers the selection below the previous object", () => {
    expect(order(lower(objects, new Set(["d"])))).toEqual(["a", "b", "d", "c"]);
    expect(order(lower(objects, new Set(["b", "d"])))).toEqual([
      "b",
      "d",
      "a",
      "c",
    ]);
  });

  it("does nothing at the end of the stack or with no selection", () => {
    expect(raise(objects, new Set(["d"])).size).toBe(0);
    expect(lower(objects, new Set(["a"])).size).toBe(0);
    expect(raise(objects, new Set()).size).toBe(0);
  });

  it("steps past objects that share a key", () => {
    const tied = [
      { id: "a", z: "a0" },
      { id: "b", z: "a1" },
      { id: "c", z: "a1" },
    ];
    const changes = raise(tied, new Set(["a"]));
    expect((changes.get("a") ?? "") > "a1").toBe(true);
    expect((lower(tied, new Set(["c"])).get("c") ?? "a1") < "a1").toBe(true);
  });

  it("returns ordered keys above every object", () => {
    const keys = keysOnTop(objects, 3);
    expect(keys).toHaveLength(3);
    expect((keys[0] ?? "") > "a3").toBe(true);
    expect([...keys].sort()).toEqual(keys);
    expect(keysOnTop(objects, 0)).toEqual([]);
  });
});
