/** Cursor colors that keep white label text at a contrast ratio of 4.5:1 or more. */
export const CURSOR_COLORS = [
  "#C62F3B",
  "#B5450B",
  "#8A5A00",
  "#1F7A4D",
  "#0F6F7A",
  "#2F5FD0",
  "#7A3FC0",
  "#A0337A",
] as const;

/** The same user gets the same color in every tab and on every device. */
export function colorFor(userId: string): string {
  let hash = 2166136261;
  for (let index = 0; index < userId.length; index += 1) {
    hash ^= userId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return CURSOR_COLORS[(hash >>> 0) % CURSOR_COLORS.length] ?? "#2F5FD0";
}

/** A surface gap, then the person's cursor color, so each avatar matches that person's cursor. */
export const ringStyle = (color: string) => ({
  boxShadow: `0 0 0 2px var(--color-surface), 0 0 0 4px ${color}`,
});
