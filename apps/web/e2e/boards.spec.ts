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
