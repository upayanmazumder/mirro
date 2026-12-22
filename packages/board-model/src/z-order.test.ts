import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { compareZ, generateKeyBetween, keyAbove } from "./z-order";

interface Vectors {
  cases: { a: string | null; b: string | null; key: string }[];
  errors: { a: string | null; b: string | null }[];
}

const vectors = JSON.parse(
  readFileSync(
    new URL("../../../testdata/fractional-index.json", import.meta.url),
    "utf8",
  ),
) as Vectors;

describe("generateKeyBetween", () => {
  it("matches every shared vector", () => {
    expect(vectors.cases.length).toBeGreaterThan(500);
    for (const { a, b, key } of vectors.cases) {
      expect(generateKeyBetween(a, b), `${String(a)} .. ${String(b)}`).toBe(
        key,
      );
      if (a !== null) expect(key > a).toBe(true);
      if (b !== null) expect(key < b).toBe(true);
    }
  });

  it("rejects every shared error vector", () => {
    expect(vectors.errors.length).toBeGreaterThan(0);
    for (const { a, b } of vectors.errors) {
      expect(() => generateKeyBetween(a, b)).toThrow();
    }
  });
});

describe("compareZ", () => {
  it("orders by key, then by id", () => {
    const items = [
      { id: "b", z: "a1" },
      { id: "a", z: "a1" },
      { id: "c", z: "Zz" },
      { id: "d", z: "a0" },
    ];
    expect(items.sort(compareZ).map((item) => item.id)).toEqual([
      "c",
      "d",
      "a",
      "b",
    ]);
    expect(compareZ({ id: "a", z: "a0" }, { id: "a", z: "a0" })).toBe(0);
  });
});

describe("keyAbove", () => {
  it("returns a key above the highest key", () => {
    expect(keyAbove([])).toBe("a0");
    expect(keyAbove(["a0", "a3", "Zz", ""])).toBe("a4");
  });

  it("skips keys longer than the sync service accepts", () => {
    expect(keyAbove(["a3", "z".repeat(200_000)])).toBe("a4");
  });
});
