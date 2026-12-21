import type { BoardObject } from "@mirro/board-model";
import type { Thread } from "../../api/gen";

export function objectLabel(object: BoardObject) {
  const text = object.text.trim();
  const kind = object.type.charAt(0).toUpperCase() + object.type.slice(1);
  return text === "" ? kind : `${kind}: ${text.slice(0, 40)}`;
}

/** Puts the pin at the top-right corner of the object, where it covers the least content. */
export function anchorFor(object: BoardObject | undefined) {
  return object === undefined
    ? { anchor_x: 0, anchor_y: 0 }
    : { anchor_x: object.x + object.w, anchor_y: object.y };
}

type Groups = { onObjects: Thread[]; onBoard: Thread[]; detached: Thread[] };

export function groupThreads(
  threads: Thread[],
  objects: ReadonlyMap<string, unknown>,
  hasDoc: boolean,
): Groups {
  const groups: Groups = { onObjects: [], onBoard: [], detached: [] };
  for (const thread of threads) {
    if (thread.object_id === null) groups.onBoard.push(thread);
    else if (!hasDoc || objects.has(thread.object_id))
      groups.onObjects.push(thread);
    else groups.detached.push(thread);
  }
  return groups;
}
