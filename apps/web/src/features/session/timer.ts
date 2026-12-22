import { SESSION_ORIGIN } from "./docStore";
import { sessionMap } from "./votes";
import type * as Y from "yjs";

export const TIMER_PRESETS_MINUTES = [1, 3, 5, 10] as const;
/** How long "Time's up" stays after the countdown ends. */
export const TIMES_UP_MS = 5_000;

export interface TimerState {
  /** The wall-clock end, in ms since the epoch. */
  endsAt: number;
  durationMs: number;
  startedBy: string;
}

export function readTimer(doc: Y.Doc): TimerState | null {
  const value = sessionMap(doc).get("timer");
  if (typeof value !== "object" || value === null) return null;
  const { endsAt, durationMs, startedBy } = value as Record<string, unknown>;
  if (
    typeof endsAt !== "number" ||
    typeof durationMs !== "number" ||
    typeof startedBy !== "string"
  )
    return null;
  return { endsAt, durationMs, startedBy };
}

export function startTimer(
  doc: Y.Doc,
  userId: string,
  durationMs: number,
  now = Date.now(),
): void {
  doc.transact(
    () =>
      sessionMap(doc).set("timer", {
        endsAt: now + durationMs,
        durationMs,
        startedBy: userId,
      } satisfies TimerState),
    SESSION_ORIGIN,
  );
}

export function stopTimer(doc: Y.Doc): void {
  doc.transact(() => sessionMap(doc).set("timer", null), SESSION_ORIGIN);
}

export type Countdown =
  | { phase: "none" }
  | { phase: "running"; remainingMs: number }
  | { phase: "done" };

/**
 * Where the countdown stands at `now`. A clock that runs ahead of the starter's never shows more than the
 * full duration. The done phase lasts five seconds, then the pill goes away.
 */
export function countdown(timer: TimerState | null, now: number): Countdown {
  if (timer === null) return { phase: "none" };
  const remaining = Math.min(timer.endsAt - now, timer.durationMs);
  if (remaining > 0) return { phase: "running", remainingMs: remaining };
  return now - timer.endsAt < TIMES_UP_MS
    ? { phase: "done" }
    : { phase: "none" };
}

/** Formats a duration as m:ss, rounding up so the last second shows 0:01. */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}
