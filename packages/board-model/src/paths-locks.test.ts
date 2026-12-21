import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { objectsMap } from "./document";
import { MAX_PATH_POINTS } from "./limits";
import { createObject, deleteObjects, updateObject } from "./mutate";
import { USER, read, sticky } from "./test-support";

const path = {
  type: "path" as const,
  x: 0,
  y: 0,
  w: 40,
  h: 30,
  points: [0, 0, 40, 30],
};

describe("paths and locks", () => {
  it("round trips path points as a shared array with stroke width", () => {
    const doc = new Y.Doc();
    const id = createObject(
      doc,
      { ...path, style: { strokeWidth: 3 } },
      { createdBy: USER },
    );
    expect(objectsMap(doc).get(id)?.get("points")).toBeInstanceOf(Y.Array);
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    expect(read(peer, id)).toMatchObject({
      ...path,
      locked: false,
      style: { strokeWidth: 3 },
    });
    updateObject(doc, id, {
      points: [0, 0, 20, 10],
      style: { strokeWidth: 30 },
    });
    expect(read(doc, id)).toMatchObject({
      points: [0, 0, 20, 10],
      style: { strokeWidth: 24 },
    });
  });

  it("rejects malformed paths before inserting anything", () => {
    const doc = new Y.Doc();
    for (const points of [
      [],
      [0, 0, 1],
      [0, 0, 1, Number.NaN],
      Array<number>(MAX_PATH_POINTS + 2).fill(0),
    ]) {
      expect(() =>
        createObject(doc, { ...path, points }, { createdBy: USER }),
      ).toThrow(RangeError);
    }
    expect(() =>
      createObject(
        doc,
        { ...sticky, points: path.points },
        { createdBy: USER },
      ),
    ).toThrow(RangeError);
    expect(objectsMap(doc).size).toBe(0);
  });

  it("keeps locked objects unchanged until the same patch unlocks them", () => {
    const doc = new Y.Doc();
    const id = createObject(
      doc,
      { ...sticky, locked: true },
      { createdBy: USER },
    );
    expect(updateObject(doc, id, { x: 500 })).toBe(false);
    expect(read(doc, id).x).toBe(sticky.x);
    expect(deleteObjects(doc, [id])).toEqual([]);
    expect(updateObject(doc, id, { locked: false, x: 500 })).toBe(true);
    expect(read(doc, id)).toMatchObject({ locked: false, x: 500 });
    expect(deleteObjects(doc, [id])).toEqual([id]);
  });

  it("reads old documents without a lock as unlocked", () => {
    const doc = new Y.Doc();
    const id = createObject(doc, sticky, { createdBy: USER });
    objectsMap(doc).get(id)?.delete("locked");
    expect(read(doc, id).locked).toBe(false);
  });
});
