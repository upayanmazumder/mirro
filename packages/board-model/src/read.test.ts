import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { objectsMap } from "./document";
import { readObject, readObjects } from "./read";

function map(entries: Record<string, unknown>): Y.Map<unknown> {
  const doc = new Y.Doc();
  const value = new Y.Map<unknown>();
  doc.getMap("scratch").set("value", value);
  for (const [key, entry] of Object.entries(entries)) value.set(key, entry);
  return value;
}

describe("readObject", () => {
  it("returns null without an id or with an unknown type", () => {
    expect(readObject(map({ type: "rect" }))).toBeNull();
    expect(readObject(map({ id: "", type: "rect" }))).toBeNull();
    expect(readObject(map({ id: "a", type: "star" }))).toBeNull();
  });

  it("fills defaults for missing and malformed fields", () => {
    expect(
      readObject(
        map({
          id: "a",
          type: "text",
          x: "1",
          w: -4,
          h: Number.NaN,
          text: "plain",
          style: "red",
        }),
      ),
    ).toEqual({
      id: "a",
      type: "text",
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      rotation: 0,
      text: "plain",
      z: "",
      parent: null,
      style: {},
      locked: false,
      createdBy: "",
      createdAt: 0,
      updatedAt: 0,
    });
  });

  it("reads a plain style object and drops unknown style values", () => {
    const object = readObject(
      map({
        id: "a",
        type: "rect",
        style: { fill: "#fff", stroke: 3, fontSize: 12, align: "justify" },
      }),
    );
    expect(object?.style).toEqual({ fill: "#fff", fontSize: 12 });
  });

  it("gives connectors endpoints that default to the box corners", () => {
    const object = readObject(
      map({
        id: "c",
        type: "connector",
        x: 1,
        y: 2,
        w: 3,
        h: 4,
        from: { objectId: 7, anchor: "middle", x: "a" },
        to: null,
      }),
    );
    expect(object).toMatchObject({
      from: { objectId: null, anchor: "center", x: 1, y: 2 },
      to: { objectId: null, anchor: "center", x: 4, y: 6 },
    });
  });
});

describe("readObjects", () => {
  it("skips unreadable objects", () => {
    const doc = new Y.Doc();
    const objects = objectsMap(doc);
    const good = new Y.Map<unknown>();
    objects.set("good", good);
    good.set("id", "good");
    good.set("type", "frame");
    objects.set("bad", new Y.Map());
    expect(readObjects(doc).map((object) => object.id)).toEqual(["good"]);
  });
});
