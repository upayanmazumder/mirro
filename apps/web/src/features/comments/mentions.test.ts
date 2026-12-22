import { describe, expect, it } from "vitest";
import {
  completeMention,
  findMentionQuery,
  insertMention,
  matchesMention,
  mentionToken,
  parseMentions,
} from "./mentions";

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

describe("findMentionQuery", () => {
  it("finds the letters after an @ that starts a word", () => {
    expect(findMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(findMentionQuery("Hi @Ol", 6)).toEqual({ start: 3, query: "Ol" });
    expect(findMentionQuery("Hi\n@ol.iv", 9)).toEqual({
      start: 3,
      query: "ol.iv",
    });
    expect(findMentionQuery("Éa @Émi and more", 7)).toEqual({
      start: 3,
      query: "Émi",
    });
  });

  it("ignores emails, finished words, and a caret that moved away", () => {
    expect(findMentionQuery("write to me@mirro.dev", 21)).toBeNull();
    expect(findMentionQuery("Hi @Olive and", 13)).toBeNull();
    expect(findMentionQuery("Hi @Olive", 3)).toBeNull();
    expect(findMentionQuery(`Hi @[Olive](user:${id}) `, 40)).toBeNull();
  });
});

describe("completeMention", () => {
  const token = "@[Olive](user:x)";

  it("replaces the typed name and adds a space", () => {
    const body = "Hi @Ol";
    const mention = findMentionQuery(body, 6);
    if (mention === null) throw new Error("no mention");
    expect(completeMention(body, 6, mention, token)).toEqual({
      body: `Hi ${token} `,
      caret: 3 + token.length + 1,
    });
  });

  it("keeps the text after the caret and reuses its space", () => {
    const body = "Hi @Ol please";
    const mention = findMentionQuery(body, 6);
    if (mention === null) throw new Error("no mention");
    expect(completeMention(body, 6, mention, token)).toEqual({
      body: `Hi ${token} please`,
      caret: 3 + token.length + 1,
    });
  });
});

describe("matchesMention", () => {
  it("matches the name or the email without regard to case", () => {
    const user = { name: "Mira Rossi", email: "mr@mirro.demo" };
    expect(matchesMention(user, "")).toBe(true);
    expect(matchesMention(user, "mir")).toBe(true);
    expect(matchesMention(user, "ROSS")).toBe(true);
    expect(matchesMention(user, "mr@")).toBe(true);
    expect(matchesMention(user, "olive")).toBe(false);
  });

  it("matches only the name when the email is hidden", () => {
    const user = { name: "Mira Rossi", email: null };
    expect(matchesMention(user, "mir")).toBe(true);
    expect(matchesMention(user, "mr@")).toBe(false);
  });
});
