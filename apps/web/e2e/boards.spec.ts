import { expect } from "@playwright/test";
import { addSticky, openBoard, person, test } from "./support";

test("a board from a template gets a preview, shows as recent, and comes back after Undo", async ({
  browser,
}) => {
  const { api, page } = await person(browser, "Fay");
  const workspaceId = await api.workspace();
  await page.goto(`/w/${workspaceId}`);
  // The empty workspace offers New board twice: in the page header and in the empty state.
  await page.getByRole("button", { name: "New board" }).first().click();
  await page.getByLabel("Board name").fill("Team retro");
  // React Aria hides the radio input under its tile, so the test presses the tile.
  await page.getByText("Retrospective", { exact: true }).click();
  await expect(
    page.getByRole("radio", { name: "Retrospective" }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Create board" }).click();
  await expect(page).toHaveURL(/\/b\//);
  const boardId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
  // The retrospective template has three frames with one note each.
  await expect.poll(async () => (await api.objects(boardId)).length).toBe(6);

  await openBoard(page, boardId);
  const uploaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/boards/${boardId}/preview`) &&
      response.request().method() === "PUT",
  );
  await addSticky(page, "Keep the demo short");
  expect((await uploaded).status()).toBe(204);

  await page.goto("/");
  await expect(
    page
      .getByRole("region", { name: "Recent boards" })
      .getByRole("link", { name: "Team retro" }),
  ).toBeVisible();

  await page.goto(`/w/${workspaceId}`);
  const card = page
    .getByRole("region", { name: "Boards" })
    .getByRole("listitem")
    .filter({ hasText: "Team retro" });
  await expect(card.locator("img")).toBeVisible();
  await page.getByRole("button", { name: "Options for Team retro" }).click();
  await page.getByRole("menuitem", { name: "Delete board" }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card).toBeVisible();
  const boards = await api.get<{ items: { name: string }[] }>(
    `/api/workspaces/${workspaceId}/boards`,
  );
  expect(boards.items.map((board) => board.name)).toContain("Team retro");
});

test("a guest who joined through a share link goes back home, and the page never asks for their workspace", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner", { serviceWorkers: "block" });
  const guest = await person(browser, "Guest", { serviceWorkers: "block" });
  const workspaceId = await owner.api.workspace("Owner team");
  const boardId = await owner.api.board(workspaceId);
  await owner.api.share(boardId, guest.api, "viewer");

  const asked: string[] = [];
  guest.page.on("request", (request) =>
    asked.push(new URL(request.url()).pathname),
  );
  await openBoard(guest.page, boardId);
  const home = guest.page.getByRole("link", { name: "Back to home" });
  await expect(home).toHaveAttribute("href", "/");
  await expect(
    guest.page.getByRole("link", { name: /^Back to Owner/ }),
  ).toHaveCount(0);
  // The guest list of workspaces loaded, and the workspace itself was never requested.
  expect(asked).toContain("/api/workspaces");
  expect(asked).not.toContain(`/api/workspaces/${workspaceId}`);

  // A member of the workspace keeps the named link.
  await openBoard(owner.page, boardId);
  await expect(
    owner.page.getByRole("link", { name: "Back to Owner team" }),
  ).toHaveAttribute("href", `/w/${workspaceId}`);
});

test("the Objects list shows no empty message until the board has synced", async ({
  browser,
}) => {
  const { api, page } = await person(browser, "Quinn", {
    serviceWorkers: "block",
  });
  const boardId = await api.board(await api.workspace());
  await api.sticky(boardId, 0, 0, "Already here");

  // The server's answer waits, as on a slow connection.
  let release = () => {};
  const held: (string | Buffer)[] = [];
  let opened = () => {};
  const intercepted = new Promise<void>((resolve) => {
    opened = resolve;
  });
  await page.routeWebSocket(/\/v1\/boards\//, (socket) => {
    opened();
    const server = socket.connectToServer();
    let open = false;
    server.onMessage((message) => {
      if (open) socket.send(message);
      else held.push(message);
    });
    release = () => {
      open = true;
      for (const message of held) socket.send(message);
    };
  });
  await page.goto(`/b/${boardId}`);
  const grid = page.getByRole("grid", { name: "Objects" });
  // The placeholder rows sit next to the list, which has no rows to show yet.
  const loading = page
    .getByRole("status")
    .filter({ hasText: "Loading the board." });
  await expect(grid).toBeAttached();
  await expect(loading).toBeVisible();
  await expect(page.getByText("Add a note and it shows up here.")).toHaveCount(
    0,
  );

  // The release can only work once the page has opened its socket.
  await intercepted;
  release();
  await expect(
    grid.getByRole("row", { name: "Sticky note: Already here" }),
  ).toBeVisible();
  await expect(loading).toHaveCount(0);
});
