import { describe, expect, it } from "vitest";
import { authorLabel, initials } from "./authors";

describe("authorLabel", () => {
  const names = new Map([
    ["u1", "Olive Owner"],
    ["u2", "Eddie"],
    ["u3", "Mirro AI"],
  ]);

  it("shows Mo for the AI user by id, even when it has no name", () => {
    expect(authorLabel("ai", names, "ai")).toBe("Mo");
    expect(authorLabel("ai", undefined, "ai")).toBe("Mo");
  });

  it("does not take a person for Mo because of their name", () => {
    expect(authorLabel("u3", names, "ai")).toBe(initials("Mirro AI"));
  });

  it("shows initials for people and nothing for unknown authors", () => {
    expect(authorLabel("u1", names, "ai")).toBe("OO");
    expect(authorLabel("u2", names, "ai")).toBe("ED");
    expect(authorLabel("nobody", names, "ai")).toBeNull();
  });
});
