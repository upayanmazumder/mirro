import * as Y from "yjs";

import { objectsMap } from "./document";
import { readObject } from "./read";
import type { BoardObject, ConnectorObject, ObjectInput } from "./types";

export const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";
export const sticky: ObjectInput = {
  type: "sticky",
  x: 10,
  y: 20,
  w: 200,
  h: 120,
  text: "Hello",
};

export function read(doc: Y.Doc, id: string): BoardObject {
  const map = objectsMap(doc).get(id);
  const object = map === undefined ? null : readObject(map);
  if (object === null) throw new Error(`missing ${id}`);
  return object;
}

export function readConnector(doc: Y.Doc, id: string): ConnectorObject {
  const object = read(doc, id);
  if (object.type !== "connector") throw new Error(`${id} is not a connector`);
  return object;
}
