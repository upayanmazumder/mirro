import { LOCAL_ORIGIN, objectsMap } from "@mirro/board-model";
import * as Y from "yjs";
import { throttle } from "../../lib/timing";

/** The live region speaks at most once in this time. Changes in between join one summary. */
export const ANNOUNCE_MS = 2000;

export interface ChangeCounts {
  added: number;
  changed: number;
  removed: number;
}

const plural = (count: number) => (count === 1 ? "object" : "objects");

/** Turns counts into one sentence, for example "Other people added 2 objects and changed 1 object." */
export function summarize({ added, changed, removed }: ChangeCounts): string {
  const parts = [
    added > 0 ? `added ${added} ${plural(added)}` : null,
    changed > 0 ? `changed ${changed} ${plural(changed)}` : null,
    removed > 0 ? `removed ${removed} ${plural(removed)}` : null,
  ].filter((part) => part !== null);
  if (parts.length === 0) return "";
  const last = parts.pop();
  const list = parts.length === 0 ? last : `${parts.join(", ")} and ${last}`;
  return `Other people ${list}.`;
}

/** Local edits and this user's undo steps are not news to this user. */
function isRemote(origin: unknown): boolean {
  return origin !== LOCAL_ORIGIN && !(origin instanceof Y.UndoManager);
}

/**
 * Calls `announce` with a summary of the changes that other people make.
 * `ready` stays false until the board has synced once, because the first sync
 * brings the board as it was, not news. Returns a function that stops watching.
 */
export function watchRemoteChanges(
  doc: Y.Doc,
  announce: (message: string) => void,
  ready: () => boolean = () => true,
): () => void {
  const objects = objectsMap(doc);
  const added = new Set<string>();
  const changed = new Set<string>();
  const removed = new Set<string>();
  const speak = throttle(ANNOUNCE_MS, () => {
    // An object that came and went inside one window is not worth a word.
    const only = (ids: Set<string>, ...skip: Set<string>[]) =>
      [...ids].filter((id) => skip.every((set) => !set.has(id))).length;
    const message = summarize({
      added: only(added, removed),
      changed: only(changed, added, removed),
      removed: only(removed, added),
    });
    added.clear();
    changed.clear();
    removed.clear();
    if (message !== "") announce(message);
  });
  const observer = (
    events: Y.YEvent<Y.AbstractType<unknown>>[],
    transaction: Y.Transaction,
  ) => {
    if (!isRemote(transaction.origin) || !ready()) return;
    for (const event of events) {
      if (event.target === objects) {
        for (const [id, change] of event.changes.keys) {
          if (change.action === "add") added.add(id);
          else if (change.action === "delete") removed.add(id);
          else changed.add(id);
        }
      } else {
        const id = event.path[0];
        if (typeof id === "string") changed.add(id);
      }
    }
    speak();
  };
  objects.observeDeep(observer);
  return () => {
    objects.unobserveDeep(observer);
    speak.cancel();
  };
}
