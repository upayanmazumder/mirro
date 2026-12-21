import * as Y from "yjs";

export const OBJECTS_KEY = "objects";
export const META_KEY = "meta";

/** Transaction origin for edits made by this client. The per-user UndoManager tracks only this origin. */
export const LOCAL_ORIGIN = "local";

export type ObjectMap = Y.Map<unknown>;

export function objectsMap(doc: Y.Doc): Y.Map<ObjectMap> {
  return doc.getMap<ObjectMap>(OBJECTS_KEY);
}
