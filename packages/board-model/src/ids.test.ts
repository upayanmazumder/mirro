import { describe, expect, it } from "vitest";

import { newObjectId } from "./ids";

describe("newObjectId", () => {
  it("returns a 26-character Crockford ULID", () => {
    expect(newObjectId()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it("encodes the time in the first 10 characters", () => {
    expect(newObjectId(0).slice(0, 10)).toBe("0000000000");
    // The ULID specification example uses this time.
    expect(newObjectId(1_469_918_176_385).slice(0, 10)).toBe("01ARYZ6S41");
    expect(newObjectId(1000) < newObjectId(2000)).toBe(true);
  });

  it("does not repeat", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newObjectId(5)));
    expect(ids.size).toBe(1000);
  });
});
