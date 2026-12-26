/** After someone dismisses an offer, it stays away this long. */
const QUIET_MS = 14 * 24 * 60 * 60 * 1000;

/** True while a dismissal that `startQuiet` stored under `key` is less than 14 days old. */
export function isQuiet(key: string): boolean {
  try {
    const at = Number(localStorage.getItem(key));
    return at > 0 && Date.now() - at < QUIET_MS;
  } catch {
    // Blocked storage shows the offer on each visit rather than never.
    return false;
  }
}

export function startQuiet(key: string): void {
  try {
    localStorage.setItem(key, String(Date.now()));
  } catch {
    // Blocked storage only means the offer returns on the next visit.
  }
}
