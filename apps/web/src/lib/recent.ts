/** A board that this browser opened. The home page lists them, newest first. */
export interface RecentBoard {
  id: string;
  name: string;
  workspaceId: string;
}

const KEY = "mirro.recent";
const MAX_RECENT = 20;

const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cached: readonly RecentBoard[] = [];

function isRecent(value: unknown): value is RecentBoard {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === "string" &&
    typeof entry.name === "string" &&
    typeof entry.workspaceId === "string"
  );
}

function parse(raw: string | null): readonly RecentBoard[] {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter(isRecent) : [];
  } catch {
    return [];
  }
}

/** The recent boards, newest first. The list keeps its identity until it changes, so React can read it directly. */
export function listRecent(): readonly RecentBoard[] {
  const raw = localStorage.getItem(KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parse(raw);
  }
  return cached;
}

function save(entries: readonly RecentBoard[]): void {
  localStorage.setItem(KEY, JSON.stringify(entries.slice(0, MAX_RECENT)));
  for (const listener of listeners) listener();
}

/** Moves the board to the front. A board opened again keeps one entry with its latest name. */
export function recordRecent(board: RecentBoard): void {
  const { id, name, workspaceId } = board;
  save([
    { id, name, workspaceId },
    ...listRecent().filter((entry) => entry.id !== id),
  ]);
}

/** Drops a board that was deleted or that this account can no longer open. */
export function removeRecent(id: string): void {
  const entries = listRecent();
  if (entries.some((entry) => entry.id === id))
    save(entries.filter((entry) => entry.id !== id));
}

/** Follows changes from this tab and from other tabs. */
export function subscribeRecent(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
