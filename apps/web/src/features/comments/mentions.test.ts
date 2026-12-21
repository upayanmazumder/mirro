import { describe, expect, it } from "vitest";
import { insertMention, mentionToken, parseMentions } from "./mentions";

const id = "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

describe("mentions", () => {
  it("builds the plan token and drops brackets from the name", () => {
    expect(mentionToken({ id, name: "Olive" })).toBe(`@[Olive](user:${id})`);
    expect(mentionToken({ id, name: "Ol[i]ve (QA)" })).toBe(
      `@[Olive QA](user:${id})`,
    );
    expect(mentionToken({ id, name: "[]" })).toBe(`@[Member](user:${id})`);
  });

  it("splits a body into text and mentions", () => {
    expect(parseMentions(`Hi @[Olive](user:${id}), look.`)).toEqual([
      { kind: "text", text: "Hi " },
      { kind: "mention", name: "Olive", userId: id },
      { kind: "text", text: ", look." },
    ]);
    expect(parseMentions("@[Olive](user:not-a-uuid)")).toEqual([
      { kind: "text", text: "@[Olive](user:not-a-uuid)" },
    ]);
  });

  it("inserts a token at the caret with spaces only where needed", () => {
    expect(insertMention("Hello", 5, "@T")).toEqual({
      body: "Hello @T ",
      caret: 9,
    });
    expect(insertMention("a  b", 2, "@T")).toEqual({
      body: "a @T b",
      caret: 4,
    });
    expect(insertMention("", 0, "@T")).toEqual({ body: "@T ", caret: 3 });
  });
});
