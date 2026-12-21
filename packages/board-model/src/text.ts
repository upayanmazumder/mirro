import diff from "fast-diff";
import type * as Y from "yjs";

import { LOCAL_ORIGIN } from "./document";

/**
 * Changes a Y.Text to the next string in one transaction, with the smallest set of
 * inserts and deletes, so concurrent edits from other users in untouched ranges survive.
 */
export function setText(
  ytext: Y.Text,
  next: string,
  origin: unknown = LOCAL_ORIGIN,
): void {
  const apply = () => {
    let index = 0;
    for (const [op, chunk] of diff(ytext.toJSON(), next)) {
      if (op === diff.EQUAL) {
        index += chunk.length;
      } else if (op === diff.DELETE) {
        ytext.delete(index, chunk.length);
      } else {
        ytext.insert(index, chunk);
        index += chunk.length;
      }
    }
  };
  if (ytext.doc === null) apply();
  else ytext.doc.transact(apply, origin);
}
