/**
 * Two letters for a name: the first letters of the first and last words, or the first two letters of one word.
 * "Olive Owner" gives "OO" and "Eddie" gives "ED".
 */
/** The name of the system user that the API creates for Mo, the AI helper. */
const AI_USER_NAME = "Mirro AI";

/** Shown on stickies that Mo made, so readers see the helper and not a person. */
const MO_LABEL = "Mo";

/** The label for a sticky: Mo for the AI user, otherwise the author's initials. */
export function authorLabel(name: string): string | null {
  return name === AI_USER_NAME ? MO_LABEL : initials(name);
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
