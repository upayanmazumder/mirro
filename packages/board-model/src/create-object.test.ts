import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { LOCAL_ORIGIN, objectsMap } from "./document";
import {
  BoardFullError,
  MAX_COORDINATE,
  MAX_OBJECTS,
  MAX_TEXT_LENGTH,
} from "./limits";
import { createObject } from "./mutate";
import { USER, read, readConnector, sticky } from "./test-support";

describe("createObject", () => {
  it("writes every field of the board document schema", () => {
    const doc = new Y.Doc();
    const id = createObject(
      doc,
      { ...sticky, style: { fill: "#FFE48A" } },
      { createdBy: USER, now: 1000 },
    );
    const map = objectsMap(doc).get(id);
    expect(map?.get("text")).toBeInstanceOf(Y.Text);
    expect(map?.get("style")).toBeInstanceOf(Y.Map);
    expect(read(doc, id)).toEqual({
      id,
      type: "sticky",
      x: 10,
      y: 20,
      w: 200,
      h: 120,
      rotation: 0,
      text: "Hello",
      z: "a0",
      parent: null,
      style: { fill: "#FFE48A" },
      locked: false,
      createdBy: USER,
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  it("puts each new object on top and keeps a given z", () => {
    const doc = new Y.Doc();
    const first = createObject(doc, sticky, { createdBy: USER });
    const second = createObject(doc, sticky, { createdBy: USER });
    const below = createObject(
      doc,
      { ...sticky, z: "Zz" },
      { createdBy: USER },
    );
    expect(read(doc, first).z < read(doc, second).z).toBe(true);
    expect(read(doc, below).z).toBe("Zz");
  });

  it("clamps numbers, cuts long text, and rejects values outside the schema", () => {
    const doc = new Y.Doc();
    const id = createObject(
      doc,
      {
        ...sticky,
        x: 2 * MAX_COORDINATE,
        w: -5,
        text: "😀".repeat(MAX_TEXT_LENGTH + 5),
      },
      { createdBy: USER },
    );
    const object = read(doc, id);
    expect(object.x).toBe(MAX_COORDINATE);
    expect(object.w).toBe(0);
    expect(Array.from(object.text)).toHaveLength(MAX_TEXT_LENGTH);
    expect(() =>
      createObject(doc, { ...sticky, y: Number.NaN }, { createdBy: USER }),
    ).toThrow(RangeError);
    expect(() =>
      createObject(
        doc,
        { ...sticky, type: "star" as "rect" },
        { createdBy: USER },
      ),
    ).toThrow(RangeError);
    expect(() => createObject(doc, sticky, { createdBy: USER, id })).toThrow(
      /already exists/,
    );
    expect(() =>
      createObject(
        doc,
        { ...sticky, parent: "loop" },
        { createdBy: USER, id: "loop" },
      ),
    ).toThrow(/own parent/);
  });

  it("refuses an object past the board limit", () => {
    const doc = new Y.Doc();
    const objects = objectsMap(doc);
    doc.transact(() => {
      for (let i = 0; i < MAX_OBJECTS; i++)
        objects.set(`o${String(i)}`, new Y.Map());
    });
    expect(() => createObject(doc, sticky, { createdBy: USER })).toThrow(
      BoardFullError,
    );
  });

  it("derives a connector box from its endpoints", () => {
    const doc = new Y.Doc();
    const box = createObject(
      doc,
      { type: "rect", x: 100, y: 100, w: 100, h: 50 },
      { createdBy: USER },
    );
    const id = createObject(
      doc,
      {
        type: "connector",
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        from: { objectId: null, anchor: "center", x: 0, y: 300 },
        to: { objectId: box, anchor: "left", x: 0, y: 0 },
      },
      { createdBy: USER },
    );
    expect(read(doc, id)).toMatchObject({ x: 0, y: 125, w: 100, h: 175 });
    const free = createObject(
      doc,
      { type: "connector", x: 5, y: 6, w: 7, h: 8 },
      { createdBy: USER },
    );
    expect(readConnector(doc, free).to).toEqual({
      objectId: null,
      anchor: "center",
      x: 12,
      y: 14,
    });
  });

  it("uses LOCAL_ORIGIN so the per-user undo stack tracks it", () => {
    const doc = new Y.Doc();
    const undo = new Y.UndoManager(objectsMap(doc), {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    });
    createObject(doc, sticky, { createdBy: USER, origin: "remote" });
    expect(undo.undoStack).toHaveLength(0);
    const id = createObject(doc, sticky, { createdBy: USER });
    expect(undo.undoStack).toHaveLength(1);
    undo.undo();
    expect(objectsMap(doc).has(id)).toBe(false);
  });
});
