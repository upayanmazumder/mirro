import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { LOCAL_ORIGIN } from "./document";
import { setText } from "./text";

describe("setText", () => {
  it("applies the smallest edit", () => {
    const doc = new Y.Doc();
    const text = doc.getText("t");
    text.insert(0, "hello world");
    const deltas: unknown[] = [];
    text.observe((event) => deltas.push(event.delta));
    setText(text, "hello brave new world!");
    setText(text, "hello world!");
    setText(text, "hello world!");
    expect(text.toJSON()).toBe("hello world!");
    expect(deltas).toEqual([
      [{ retain: 6 }, { insert: "brave new " }, { retain: 5 }, { insert: "!" }],
      [{ retain: 6 }, { delete: 10 }],
    ]);
  });

  it("uses LOCAL_ORIGIN by default", () => {
    const doc = new Y.Doc();
    const origins: unknown[] = [];
    doc.on("afterTransaction", (transaction: Y.Transaction) =>
      origins.push(transaction.origin),
    );
    setText(doc.getText("t"), "a");
    setText(doc.getText("t"), "ab", "other");
    expect(origins).toEqual([LOCAL_ORIGIN, "other"]);
  });
});
