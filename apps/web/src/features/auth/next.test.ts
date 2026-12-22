import { describe, expect, it } from "vitest";
import { nextSearch, safeNext } from "./next";

describe("safeNext", () => {
  it.each([
    ["/w/123?sort=name", "/w/123?sort=name"],
    ["/", "/"],
    ["https://evil.example", "/"],
    ["//evil.example/path", "/"],
    ["/\\evil.example", "/"],
    [undefined, "/"],
    [42, "/"],
  ])("maps %s to %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});

describe("nextSearch", () => {
  it("keeps the demo editor and drops any other demo value", () => {
    expect(nextSearch.parse({ demo: "editor" }).demo).toBe("editor");
    expect(nextSearch.parse({ demo: "owner" }).demo).toBeUndefined();
    expect(nextSearch.parse({}).demo).toBeUndefined();
  });
});
