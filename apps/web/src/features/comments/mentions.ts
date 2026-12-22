/** The mention token from the plan: @[Display Name](user:<uuid>). */
const TOKEN = /@\[([^\]]+)\]\(user:([0-9a-f-]{36})\)/g;

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "mention"; name: string; userId: string };

/** Brackets in a name would end the token early, so the token drops them. */
export function mentionToken(user: { id: string; name: string }) {
  const name = user.name.replace(/[[\]()]/g, "").trim() || "Member";
  return `@[${name}](user:${user.id})`;
}

export function parseMentions(body: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of body.matchAll(TOKEN)) {
    if (match.index > last) {
      segments.push({ kind: "text", text: body.slice(last, match.index) });
    }
    segments.push({
      kind: "mention",
      name: match[1] ?? "",
      userId: match[2] ?? "",
    });
    last = match.index + match[0].length;
  }
  if (last < body.length) {
    segments.push({ kind: "text", text: body.slice(last) });
  }
  return segments;
}

/** Puts a token at the caret with a space on each side where the text needs one. */
export function insertMention(
  body: string,
  caret: number,
  token: string,
): { body: string; caret: number } {
  const before = body.slice(0, caret);
  const after = body.slice(caret);
  const lead = before === "" || /\s$/.test(before) ? "" : " ";
  const trail = /^\s/.test(after) ? "" : " ";
  const inserted = `${lead}${token}${trail}`;
  return {
    body: before + inserted + after,
    caret: before.length + inserted.length,
  };
}

export interface MentionQuery {
  /** Where the "@" sits in the body. */
  start: number;
  /** The letters typed after it. */
  query: string;
}

/**
 * Finds the "@name" that the caret is at the end of, if there is one.
 * The "@" must start the text or follow a space, so an email address does not count.
 */
export function findMentionQuery(
  body: string,
  caret: number,
): MentionQuery | null {
  const match = /(?:^|\s)@([\p{L}\p{N}._-]*)$/u.exec(body.slice(0, caret));
  if (match === null) return null;
  const query = match[1] ?? "";
  return { start: caret - query.length - 1, query };
}

/** Swaps the "@name" for a token, with a space after it where the text needs one. */
export function completeMention(
  body: string,
  caret: number,
  mention: MentionQuery,
  token: string,
): { body: string; caret: number } {
  const before = body.slice(0, mention.start);
  const after = body.slice(caret);
  const joined = after.startsWith(" ");
  const inserted = joined || after.startsWith("\n") ? token : `${token} `;
  return {
    body: before + inserted + after,
    caret: before.length + inserted.length + (joined ? 1 : 0),
  };
}

/**
 * The same match as the member search, which looks in the name and the email.
 * The email is null when the caller may not see member emails.
 */
export function matchesMention(
  user: { name: string; email: string | null },
  query: string,
): boolean {
  const needle = query.toLowerCase();
  return (
    user.name.toLowerCase().includes(needle) ||
    (user.email?.toLowerCase().includes(needle) ?? false)
  );
}
