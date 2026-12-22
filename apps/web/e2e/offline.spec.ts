import { expect, type WebSocketRoute } from "@playwright/test";
import { expectReplica, snapshot, syncedSnapshot } from "./document";
import {
  addSticky,
  canvas,
  moveRight,
  objectRows,
  openBoard,
  person,
  test,
} from "./support";

test("edits made offline merge with edits made online", async ({ browser }) => {
  const a = await person(browser, "Ana");
  const b = await person(browser, "Ben");
  const boardId = await a.api.board(await a.api.workspace());
  await a.api.share(boardId, b.api, "editor");
  // Chromium's offline mode leaves an open WebSocket alone, so the test closes A's board socket itself.
  let offline = false;
  const sockets: WebSocketRoute[] = [];
  await a.page.routeWebSocket(/\/v1\/boards\//, (socket) => {
    if (offline) {
      void socket.close();
      return;
    }
    socket.connectToServer();
    sockets.push(socket);
  });
  await openBoard(a.page, boardId);
  await openBoard(b.page, boardId);
  for (let index = 0; index < 10; index++)
    await addSticky(a.page, `note ${index}`);
  await expect(objectRows(b.page, "Sticky note")).toHaveCount(10);
  const positions = async () =>
    Object.fromEntries(
      (
        await a.api.get<{ objects: { text: string; x: number }[] }>(
          `/api/boards/${boardId}/objects`,
        )
      ).objects.map((object) => [object.text, object.x]),
    );
  await syncedSnapshot(a.page, a.api, boardId);
  const before = await positions();

  offline = true;
  await a.context.setOffline(true);
  await Promise.all(sockets.map((socket) => socket.close()));
  await expect(
    a.page.getByRole("status").filter({ hasText: "offline" }),
  ).toBeVisible();
  await canvas(a.page).focus();
  for (let index = 0; index < 5; index++)
    await moveRight(a.page, `Sticky note: note ${index}`);
  for (let index = 5; index < 10; index++)
    await moveRight(b.page, `Sticky note: note ${index}`);
  offline = false;
  await a.context.setOffline(false);

  // Each move adds 8 to x.
  const expected = Object.fromEntries(
    Object.entries(before).map(([text, x]) => [text, x + 8]),
  );
  await expect.poll(positions, { timeout: 30_000 }).toEqual(expected);
  const merged = snapshot(await a.api.objects(boardId));
  for (const { page } of [a, b]) {
    await expect(
      page.getByRole("status").filter({ hasText: "offline" }),
    ).toHaveCount(0);
    await expectReplica(page, boardId, merged);
  }
});

test("the board shows offline within a second of the network dropping", async ({
  browser,
}) => {
  const a = await person(browser, "Ana");
  const boardId = await a.api.board(await a.api.workspace());
  await openBoard(a.page, boardId);
  const offline = a.page.getByRole("status").filter({ hasText: "offline" });
  await expect(
    a.page.getByRole("status").filter({ hasText: "Saved" }),
  ).toBeVisible();

  // The test leaves the socket open, as a real dropped network does.
  await a.context.setOffline(true);
  await expect(offline).toBeVisible({ timeout: 1_000 });
  await addSticky(a.page, "written offline");

  await a.context.setOffline(false);
  await expect(offline).toHaveCount(0);
  await expect.poll(async () => (await a.api.objects(boardId)).length).toBe(1);
});

test("the board says reconnecting, not offline, while only the server is out of reach", async ({
  browser,
}) => {
  const a = await person(browser, "Ana");
  const boardId = await a.api.board(await a.api.workspace());
  // The browser keeps its network. Only the board socket fails.
  let serverDown = false;
  const sockets: WebSocketRoute[] = [];
  await a.page.routeWebSocket(/\/v1\/boards\//, (socket) => {
    if (serverDown) {
      void socket.close();
      return;
    }
    socket.connectToServer();
    sockets.push(socket);
  });
  await openBoard(a.page, boardId);
  const status = a.page.getByRole("status");
  await expect(status.filter({ hasText: "Saved" })).toBeVisible();

  serverDown = true;
  await Promise.all(sockets.map((socket) => socket.close()));
  await expect(
    status.filter({
      hasText: "Reconnecting. Your changes are kept on this device.",
    }),
  ).toBeVisible();
  await expect(status.filter({ hasText: /offline/i })).toHaveCount(0);

  serverDown = false;
  await expect(status.filter({ hasText: "Saved" })).toBeVisible({
    timeout: 30_000,
  });
});
