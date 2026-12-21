import { session } from "./session";

let restored: Promise<unknown> | null = null;

/** Restores the session from the refresh cookie once per page load. A failure lets the next navigation try again. */
export function restoreSession(): Promise<unknown> {
  restored ??= session.refresh().catch((error: unknown) => {
    restored = null;
    throw error;
  });
  return restored;
}
