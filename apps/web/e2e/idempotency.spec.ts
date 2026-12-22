import { expect } from "@playwright/test";
import { person, test } from "./support";

test("a double click with a dropped first response creates one board", async ({
  browser,
}) => {
  const { api, page } = await person(browser, "Dee");
  const workspaceId = await api.workspace();
  let dropped = false;
  await page.route(`**/api/workspaces/${workspaceId}/boards`, async (route) => {
    if (route.request().method() !== "POST" || dropped) {
      await route.continue();
      return;
    }
    dropped = true;
    // The server creates the board, but the browser never sees the response.
    await route.fetch();
    await route.abort("connectionreset");
  });
  await page.goto(`/w/${workspaceId}`);
  // The empty workspace offers New board twice: in the page header and in the empty state.
  await page.getByRole("button", { name: "New board" }).first().click();
  await page.getByLabel("Board name").fill("Only once");
  await page.getByRole("button", { name: "Create board" }).dblclick();
  await expect(page).toHaveURL(/\/b\//);
  const boards = await api.get<{ items: { name: string }[] }>(
    `/api/workspaces/${workspaceId}/boards`,
  );
  expect(
    boards.items.filter((board) => board.name === "Only once"),
  ).toHaveLength(1);
});
