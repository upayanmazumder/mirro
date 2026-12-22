const PREFIX = "mirro:board:";

/**
 * Names the IndexedDB replica of one board for one user.
 * The user id keeps one account's unsynced edits from reaching another account on a shared browser.
 */
export function boardCacheName(userId: string, boardId: string): string {
  return `${PREFIX}${userId}:${boardId}`;
}

/** Deletes every local board replica, including ones from before replicas carried a user id. */
export async function clearBoardCaches(
  factory: IDBFactory = indexedDB,
): Promise<void> {
  const databases = await factory.databases();
  await Promise.all(
    databases
      .map((database) => database.name)
      .filter((name): name is string => name?.startsWith(PREFIX) ?? false)
      .map(
        (name) =>
          new Promise<void>((resolve) => {
            const request = factory.deleteDatabase(name);
            // A blocked delete still runs once the open board closes its copy.
            request.onsuccess =
              request.onerror =
              request.onblocked =
                () => resolve();
          }),
      ),
  );
}
