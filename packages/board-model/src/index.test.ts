import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import * as model from "./index";

describe("package entry", () => {
  it("creates, reads, and hit-tests through the public API", () => {
    const doc = new Y.Doc();
    const id = model.createObject(
      doc,
      { type: "sticky", x: 0, y: 0, w: 10, h: 10 },
      { createdBy: "u" },
    );
    const [object] = model.readObjects(doc);
    expect(object?.id).toBe(id);
    expect(object && model.hitTest(object, { x: 5, y: 5 })).toBe(true);
    expect(model.objectsMap(doc).size).toBe(1);
    expect(doc.share.has(model.OBJECTS_KEY)).toBe(true);
  });
});
