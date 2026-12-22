import { createObject } from "@mirro/board-model";
import { expect, type WebSocketRoute } from "@playwright/test";
import * as Y from "yjs";
import { readEventFrame } from "../src/features/realtime/events";
import { updateFrame } from "../src/features/realtime/frames";
import { openBoard, person, test } from "./support";

for (const role of ["viewer", "commenter"] as const) {
  test(`a ${role} cannot edit, and the server drops a forced update`, async ({
    browser,
  }) => {
    const owner = await person(browser, "Owner");
    const guest = await person(browser, role);
    const boardId = await owner.api.board(await owner.api.workspace());
    await owner.api.share(boardId, guest.api, role);
    await owner.api.sticky(boardId, 0, 0, "Keep me");

    const servers: WebSocketRoute[] = [];
    let rejected = false;
    await guest.page.routeWebSocket(/\/v1\/boards\//, (socket) => {
      const server = socket.connectToServer();
      servers.push(server);
      server.onMessage((message) => {
        socket.send(message);
        if (typeof message === "string") return;
        const json = readEventFrame(new Uint8Array(message));
        if (json !== null) {
          const event = JSON.parse(json) as { type: string; code?: string };
          if (event.type === "error" && event.code === "read_only")
            rejected = true;
        }
      });
    });
    await openBoard(guest.page, boardId);
    const tools = guest.page.locator('[aria-label="Tools"]');
    // The dock shows people who cannot edit only the tools that move around and select.
    for (const tool of ["Select", "Pan"])
      await expect(tools.getByLabel(tool, { exact: true })).toBeEnabled();
    for (const tool of ["Sticky note", "Rectangle", "Frame"])
      await expect(tools.getByLabel(tool, { exact: true })).toHaveCount(0);

    const forged = new Y.Doc();
    createObject(
      forged,
      { type: "sticky", x: 500, y: 500, w: 200, h: 200, text: "Forced" },
      { createdBy: guest.api.account.id },
    );
    const server = servers.at(-1);
    expect(server).toBeDefined();
    server?.send(Buffer.from(updateFrame(Y.encodeStateAsUpdate(forged))));

    await expect.poll(() => rejected).toBe(true);
    const objects = await owner.api.objects(boardId);
    expect(objects).toHaveLength(1);
  });
}
