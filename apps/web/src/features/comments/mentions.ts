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
