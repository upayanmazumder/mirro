/** Lowercase text without accents, so "resume" finds "Résumé". */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * True when every word of the query appears in the text, in any order.
 * An empty query matches everything.
 */
export function matches(text: string, query: string): boolean {
  const folded = fold(text);
  return fold(query)
    .split(/\s+/)
    .filter((word) => word !== "")
    .every((word) => folded.includes(word));
}

/** The rows of one palette section that match the query. */
export function filterRows<T extends { name: string }>(
  rows: readonly T[],
  query: string,
): T[] {
  return rows.filter((row) => matches(row.name, query));
}
