import { describe, expect, it } from "vitest";
import { authorLabel, initials } from "./authors";

describe("authorLabel", () => {
  it("shows Mo for the AI system user", () => {
    expect(authorLabel("Mirro AI")).toBe("Mo");
  });

  it("shows initials for people", () => {
    expect(authorLabel("Olive Owner")).toBe("OO");
    expect(authorLabel("Eddie")).toBe("ED");
    expect(authorLabel("Mirro Artist")).toBe(initials("Mirro Artist"));
  });
});
