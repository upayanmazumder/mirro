import { readObjects } from "@mirro/board-model";
import { expect, type Page } from "@playwright/test";
import * as Y from "yjs";
import type { BoardObject } from "../src/api/gen";
import type { Api } from "./support";

type SnapshotObject = Pick<
  BoardObject,
  | "id"
  | "type"
  | "text"
  | "x"
  | "y"
  | "w"
  | "h"
  | "rotation"
  | "parent"
  | "z"
  | "style"
  | "from"
  | "to"
>;

export function snapshot(objects: BoardObject[]): SnapshotObject[] {
  return objects
    .map((object) => ({
      id: object.id,
      type: object.type,
      text: object.text,
      x: object.x,
      y: object.y,
      w: object.w,
      h: object.h,
      rotation: object.rotation ?? 0,
      parent: object.parent ?? null,
      z: object.z ?? "",
      style: object.style ?? {},
      from: object.from,
      to: object.to,
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

/** Read the browser's own persisted replica, without opening another sync connection. */
export async function localSnapshot(page: Page, boardId: string) {
  const updates = await page.evaluate(async (id) => {
    // Replica names carry the user id, so find the one for this board.
    const name = (await indexedDB.databases())
      .map((database) => database.name ?? "")
      .find(
        (candidate) =>
          candidate.startsWith("mirro:board:") && candidate.endsWith(`:${id}`),
      );
    if (!name) throw new Error("No local replica for this board.");
    return new Promise<number[][]>((resolve, reject) => {
      const opening = indexedDB.open(name);
      opening.onerror = () =>
        reject(
          new Error("Could not open the local replica.", {
            cause: opening.error,
          }),
        );
      opening.onsuccess = () => {
        const db = opening.result;
        const transaction = db.transaction("updates", "readonly");
        const request = transaction.objectStore("updates").getAll();
        request.onsuccess = () =>
          resolve(
            (request.result as Uint8Array[]).map((update) => [...update]),
          );
        request.onerror = () =>
          reject(
            new Error("Could not read the local replica.", {
              cause: request.error,
            }),
          );
        transaction.oncomplete = () => db.close();
        transaction.onabort = () => {
          db.close();
          reject(
            new Error("The local replica read aborted.", {
              cause: transaction.error,
            }),
          );
        };
      };
    });
  }, boardId);
  const doc = new Y.Doc();
  try {
    for (const update of updates) Y.applyUpdate(doc, Uint8Array.from(update));
    return snapshot(readObjects(doc));
  } finally {
    doc.destroy();
  }
}

export async function syncedSnapshot(page: Page, api: Api, boardId: string) {
  const expected = await localSnapshot(page, boardId);
  await expect
    .poll(async () => snapshot(await api.objects(boardId)))
    .toEqual(expected);
  return expected;
}

export async function expectReplica(
  page: Page,
  boardId: string,
  expected: SnapshotObject[],
) {
  await expect.poll(() => localSnapshot(page, boardId)).toEqual(expected);
}
