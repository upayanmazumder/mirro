/**
 * Two letters for a name: the first letters of the first and last words, or the first two letters of one word.
 * "Olive Owner" gives "OO" and "Eddie" gives "ED".
 */
/** Shown on stickies that Mo made, so readers see the helper and not a person. */
const MO_LABEL = "Mo";

/**
 * The label for a sticky: Mo for the AI user, otherwise the author's initials.
 * The AI user is not a board member, so it is matched by id and never has a name here.
 */
export function authorLabel(
  userId: string,
  names: ReadonlyMap<string, string> | undefined,
  aiUserId: string,
): string | null {
  if (userId === aiUserId) return MO_LABEL;
  const name = names?.get(userId);
  return name === undefined ? null : initials(name);
}

export function initials(name: string): string | null {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (first === undefined) return null;
  const last = words.at(-1) ?? first;
  const letters =
    words.length === 1
      ? graphemes(first).slice(0, 2).join("")
      : `${graphemes(first)[0] ?? ""}${graphemes(last)[0] ?? ""}`;
  return letters.toUpperCase();
}

const segmenter = new Intl.Segmenter();

/** Splits text into the characters that a reader sees, so accented letters stay whole. */
function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (part) => part.segment);
}
