import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { LOCAL_ORIGIN, objectsMap } from "./document";
import { createObject, deleteObjects, updateObject } from "./mutate";
import { USER, read, readConnector, sticky } from "./test-support";

describe("updateObject", () => {
  it("changes only the given fields and stamps updatedAt", () => {
    const doc = new Y.Doc();
    const id = createObject(
      doc,
      { ...sticky, style: { fill: "#FFE48A" } },
      { createdBy: USER, now: 1 },
    );
    expect(
      updateObject(
        doc,
        id,
        {
          x: 50,
          rotation: 15,
          z: "b0",
          parent: "frame",
          style: { align: "center", fontSize: 5000 },
          text: "Hi",
        },
        { now: 2 },
      ),
    ).toBe(true);
    expect(read(doc, id)).toMatchObject({
      x: 50,
      y: 20,
      rotation: 15,
      z: "b0",
      parent: "frame",
      text: "Hi",
      style: { fill: "#FFE48A", align: "center", fontSize: 1000 },
      updatedAt: 2,
    });
    expect(() => updateObject(doc, id, { parent: id })).toThrow(/own parent/);
    expect(() =>
      updateObject(doc, id, { style: { align: "justify" as "left" } }),
    ).toThrow(RangeError);
  });

  it("sends no update for a patch that changes nothing", () => {
    const doc = new Y.Doc();
    const id = createObject(doc, sticky, { createdBy: USER });
    let updates = 0;
    doc.on("update", () => updates++);
    updateObject(doc, id, { x: 10, y: 20, text: "Hello", style: {} });
    expect(updates).toBe(0);
    expect(read(doc, id).updatedAt).toBeGreaterThan(0);
  });

  it("returns false for a missing or unreadable object", () => {
    const doc = new Y.Doc();
    objectsMap(doc).set("broken", new Y.Map());
    expect(updateObject(doc, "missing", { x: 1 })).toBe(false);
    expect(updateObject(doc, "broken", { x: 1 })).toBe(false);
  });

  it("keeps a concurrent text edit from another user", () => {
    const alice = new Y.Doc();
    const id = createObject(
      alice,
      { ...sticky, text: "plan the retro" },
      { createdBy: USER },
    );
    const bob = new Y.Doc();
    Y.applyUpdate(bob, Y.encodeStateAsUpdate(alice));
    updateObject(alice, id, { text: "plan the big retro" });
    updateObject(bob, id, { text: "plan the retro today" });
    Y.applyUpdate(alice, Y.encodeStateAsUpdate(bob));
    Y.applyUpdate(bob, Y.encodeStateAsUpdate(alice));
    expect(read(alice, id).text).toBe("plan the big retro today");
    expect(read(bob, id).text).toBe("plan the big retro today");
  });

  it("replaces a plain string text with a Y.Text", () => {
    const doc = new Y.Doc();
    const id = createObject(doc, sticky, { createdBy: USER });
    objectsMap(doc).get(id)?.set("text", "plain");
    updateObject(doc, id, { text: "rich" });
    expect(objectsMap(doc).get(id)?.get("text")).toBeInstanceOf(Y.Text);
    expect(read(doc, id).text).toBe("rich");
  });

  it("moves attached connectors with their shape and ignores a connector box patch", () => {
    const doc = new Y.Doc();
    const a = createObject(
      doc,
      { type: "rect", x: 0, y: 0, w: 100, h: 100 },
      { createdBy: USER },
    );
    const b = createObject(
      doc,
      { type: "ellipse", x: 300, y: 0, w: 100, h: 100 },
      { createdBy: USER },
    );
    const link = createObject(
      doc,
      {
        type: "connector",
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        from: { objectId: a, anchor: "right", x: 0, y: 0 },
        to: { objectId: b, anchor: "left", x: 0, y: 0 },
      },
      { createdBy: USER },
    );
    expect(read(doc, link)).toMatchObject({ x: 100, y: 50, w: 200, h: 0 });
    updateObject(doc, b, { y: 200 });
    expect(read(doc, link)).toMatchObject({ x: 100, y: 50, w: 200, h: 200 });
    updateObject(doc, link, {
      x: 999,
      to: { objectId: null, anchor: "center", x: 100, y: 0 },
    });
    expect(read(doc, link)).toMatchObject({ x: 100, y: 0, w: 0, h: 50 });
  });
});

describe("deleteObjects", () => {
  it("deletes existing ids and frees children and connector ends", () => {
    const doc = new Y.Doc();
    const frame = createObject(
      doc,
      { type: "frame", x: 0, y: 0, w: 400, h: 400 },
      { createdBy: USER },
    );
    const child = createObject(
      doc,
      { ...sticky, parent: frame },
      { createdBy: USER },
    );
    const link = createObject(
      doc,
      {
        type: "connector",
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        from: { objectId: frame, anchor: "bottom", x: 0, y: 0 },
        to: { objectId: child, anchor: "top", x: 0, y: 0 },
      },
      { createdBy: USER },
    );
    expect(deleteObjects(doc, [frame, "missing"])).toEqual([frame]);
    expect(objectsMap(doc).has(frame)).toBe(false);
    expect(read(doc, child).parent).toBeNull();
    const connector = readConnector(doc, link);
    expect(connector.from).toEqual({
      objectId: null,
      anchor: "bottom",
      x: 200,
      y: 400,
    });
    expect(connector.to.objectId).toBe(child);
    expect(deleteObjects(doc, ["missing"])).toEqual([]);
  });

  it("deletes in one undo step", () => {
    const doc = new Y.Doc();
    const undo = new Y.UndoManager(objectsMap(doc), {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    });
    const ids = [
      createObject(doc, sticky, { createdBy: USER }),
      createObject(doc, sticky, { createdBy: USER }),
    ];
    undo.stopCapturing();
    deleteObjects(doc, ids);
    expect(objectsMap(doc).size).toBe(0);
    undo.undo();
    expect(objectsMap(doc).size).toBe(2);
  });
});
