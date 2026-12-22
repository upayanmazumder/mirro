import type { RealtimeEvent } from "../../api/gen";

// Everything the notification socket needs lives here, so the app shell does not load Yjs.
// The board provider uses the same code.

/** Returns a fresh ticket, or null when the user can no longer open this board. */
export type TicketSource = () => Promise<string | null>;

export const BACKOFF_BASE_MS = 500;
export const BACKOFF_CAP_MS = 15_000;

/** Full jitter: a uniform delay between 0 and the capped exponential step. */
export function backoffDelay(attempt: number, random: () => number): number {
  return random() * Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** attempt);
}

/**
 * Calls the handlers on the window `offline` and `online` events. Returns the function that removes them.
 * Chromium keeps a dead socket open when the network drops, so the socket owners close it themselves.
 */
export function watchNetwork(handlers: {
  offline: () => void;
  online: () => void;
}): () => void {
  window.addEventListener("offline", handlers.offline);
  window.addEventListener("online", handlers.online);
  return () => {
    window.removeEventListener("offline", handlers.offline);
    window.removeEventListener("online", handlers.online);
  };
}

/** True when the browser knows that it has no network. Retries wait for `online` then. */
export function isOffline(): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine;
}

export function parseEvent(json: string): RealtimeEvent | null {
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === "object" &&
      value !== null &&
      typeof (value as { type?: unknown }).type === "string"
      ? (value as RealtimeEvent)
      : null;
  } catch {
    return null;
  }
}

/** Frame tag from docs/reference/realtime-protocol.md. */
export const MESSAGE_EVENT = 100;

/** Reads a lib0 variable-length unsigned integer. Returns the value and the next offset. */
function readVarUint(data: Uint8Array, offset: number): [number, number] {
  let value = 0;
  let scale = 1;
  for (let at = offset; at < data.length; at++) {
    const byte = data[at] as number;
    value += (byte & 0x7f) * scale;
    if (byte < 0x80) return [value, at + 1];
    scale *= 128;
  }
  throw new RangeError("The frame ends inside a number.");
}

/** Reads a Mirro event frame. Returns null for any other frame. */
export function readEventFrame(data: Uint8Array): string | null {
  const [tag, start] = readVarUint(data, 0);
  if (tag !== MESSAGE_EVENT) return null;
  const [length, textStart] = readVarUint(data, start);
  if (textStart + length > data.length)
    throw new RangeError("The frame ends inside a string.");
  return new TextDecoder().decode(data.subarray(textStart, textStart + length));
}
