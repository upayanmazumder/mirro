import { createObject } from "@mirro/board-model";
import { expect, test, type WebSocketRoute } from "@playwright/test";
import * as Y from "yjs";
import { updateFrame } from "../src/features/realtime/frames";
import { openBoard, person } from "./support";

for (const role of ["viewer", "commenter"] as const) {
  test(`a ${role} cannot edit, and the server drops a forced update`, async ({
    browser,
    request,
  }) => {
    const owner = await person(browser, request, "Owner");
    const guest = await person(browser, request, role);
    const boardId = await owner.api.board(await owner.api.workspace());
    await owner.api.share(boardId, guest.api, role);
    await owner.api.sticky(boardId, 0, 0, "Keep me");

    const servers: WebSocketRoute[] = [];
    await guest.page.routeWebSocket(/\/v1\/boards\//, (socket) => {
      servers.push(socket.connectToServer());
    });
    await openBoard(guest.page, boardId);
    const tools = guest.page.locator('[aria-label="Tools"]');
    for (const tool of ["Sticky note", "Rectangle", "Frame"])
      await expect(tools.getByLabel(tool, { exact: true })).toBeDisabled();

    const forged = new Y.Doc();
    createObject(
      forged,
      { type: "sticky", x: 500, y: 500, w: 200, h: 200, text: "Forced" },
      { createdBy: guest.api.account.id },
    );
    const server = servers.at(-1);
    expect(server).toBeDefined();
    server?.send(Buffer.from(updateFrame(Y.encodeStateAsUpdate(forged))));

    await guest.page.waitForTimeout(2_000);
    const objects = await owner.api.objects(boardId);
    expect(objects).toHaveLength(1);
  });
}
