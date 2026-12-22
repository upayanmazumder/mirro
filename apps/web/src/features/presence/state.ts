import { MAX_COORDINATE, type Point } from "@mirro/board-model";
import type { Awareness } from "y-protocols/awareness";

export type PresenceUser = { id: string; name: string; color: string };

/** What one client shows: its camera, and its canvas size in screen pixels. */
export type PresenceView = {
  x: number;
  y: number;
  zoom: number;
  w: number;
  h: number;
};

/**
 * The awareness state of one client: `{user, cursor, selection, view}`. The cursor is in board coordinates.
 * Older clients send no view, so people can follow only clients that send one.
 */
export type PresenceState = {
  user: PresenceUser;
  cursor: Point | null;
  selection: string[];
  view?: PresenceView;
};

export type Peer = PresenceState & { clientId: number };

const COLOR = /^#[0-9a-f]{6}$/i;
export const MAX_SELECTION = 500;

function isPoint(value: unknown): value is Point {
  const point = value as Partial<Point> | null;
  return (
    typeof point === "object" &&
    point !== null &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y)
  );
}

/** No screen is this many pixels wide, so a larger view size is not real. */
const MAX_VIEW_PIXELS = 100_000;

const within = (value: unknown, min: number, max: number): boolean =>
  typeof value === "number" && value >= min && value <= max;

/**
 * A follower's camera comes from the view, so it stays inside the board's coordinate range.
 * At much larger values a canvas step of 24 units no longer changes the number, and painting never ends.
 */
function isView(value: unknown): value is PresenceView {
  if (typeof value !== "object" || value === null) return false;
  const { x, y, zoom, w, h } = value as Partial<PresenceView>;
  return (
    within(x, -MAX_COORDINATE, MAX_COORDINATE) &&
    within(y, -MAX_COORDINATE, MAX_COORDINATE) &&
    within(zoom, Number.MIN_VALUE, Number.MAX_VALUE) &&
    within(w, 1, MAX_VIEW_PIXELS) &&
    within(h, 1, MAX_VIEW_PIXELS)
  );
}

/** Peers can send any JSON, so a state renders only when its shape is valid. */
export function parsePresence(value: unknown): PresenceState | null {
  if (typeof value !== "object" || value === null) return null;
  const { user, cursor, selection, view } = value as Record<string, unknown>;
  const candidate = user as Partial<PresenceUser> | null;
  if (
    typeof candidate !== "object" ||
    candidate === null ||
    typeof candidate.id !== "string" ||
    typeof candidate.name !== "string" ||
    typeof candidate.color !== "string" ||
    !COLOR.test(candidate.color)
  )
    return null;
  return {
    user: { id: candidate.id, name: candidate.name, color: candidate.color },
    cursor: isPoint(cursor) ? { x: cursor.x, y: cursor.y } : null,
    selection: Array.isArray(selection)
      ? selection
          .filter((id): id is string => typeof id === "string")
          .slice(0, MAX_SELECTION)
      : [],
    ...(isView(view)
      ? {
          view: {
            x: view.x,
            y: view.y,
            zoom: view.zoom,
            w: view.w,
            h: view.h,
          },
        }
      : {}),
  };
}

export function peersOf(awareness: Awareness): Peer[] {
  const peers: Peer[] = [];
  for (const [clientId, value] of awareness.getStates()) {
    if (clientId === awareness.clientID) continue;
    const state = parsePresence(value);
    if (state) peers.push({ ...state, clientId });
  }
  return peers;
}

/** Cursor colors that keep white label text at a contrast ratio of 4.5:1 or more. */
const PALETTE = [
  "#C62F3B",
  "#B5450B",
  "#8A5A00",
  "#1F7A4D",
  "#0F6F7A",
  "#2F5FD0",
  "#7A3FC0",
  "#A0337A",
];

/** The same user gets the same color in every tab and on every device. */
export function colorFor(userId: string): string {
  let hash = 2166136261;
  for (let index = 0; index < userId.length; index += 1) {
    hash ^= userId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return PALETTE[(hash >>> 0) % PALETTE.length] ?? "#2F5FD0";
}
