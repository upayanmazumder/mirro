import { describe, expect, it } from "vitest";
import { boardCacheName, clearBoardCaches } from "./boardCache";

function fakeFactory(names: string[]) {
  const deleted: string[] = [];
  const factory = {
    databases: () =>
      Promise.resolve(names.map((name) => ({ name, version: 1 }))),
    deleteDatabase(name: string): Partial<IDBOpenDBRequest> {
      deleted.push(name);
      const request: Partial<IDBOpenDBRequest> = {};
      queueMicrotask(() => {
        request.onsuccess?.call(
          request as IDBOpenDBRequest,
          new Event("success"),
        );
      });
      return request;
    },
  } as unknown as IDBFactory;
  return { factory, deleted };
}

describe("board cache", () => {
  it("names each replica by user and board", () => {
    expect(boardCacheName("u1", "b1")).not.toBe(boardCacheName("u2", "b1"));
  });

  it("deletes every board replica on sign-out and keeps other databases", async () => {
    const { factory, deleted } = fakeFactory([
      boardCacheName("u1", "b1"),
      "mirro:board:b2",
      "keyval-store",
    ]);
    await clearBoardCaches(factory);
    expect(deleted.sort()).toEqual(
      [boardCacheName("u1", "b1"), "mirro:board:b2"].sort(),
    );
  });
});
