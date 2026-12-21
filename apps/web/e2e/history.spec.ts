import { expect, test } from "@playwright/test";
import { addSticky, objectRows, openBoard, person } from "./support";

test("restoring a version brings both people back to it", async ({
  browser,
  request,
}) => {
  const owner = await person(browser, request, "Owner");
  const editor = await person(browser, request, "Editor");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, editor.api, "editor");
  await owner.api.sticky(boardId, 0, 0, "First");
  await owner.api.sticky(boardId, 240, 0, "Second");
  await openBoard(owner.page, boardId);
  await openBoard(editor.page, boardId);

  const page = owner.page;
  await page.getByRole("tab", { name: "History" }).click();
  await page.getByRole("button", { name: "Save version" }).click();
  await page.getByLabel("Version name").fill("Two notes");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Saved versions" }),
  ).toContainText("Two notes");

  await addSticky(editor.page, "Third");
  await expect(objectRows(page, "Sticky note")).toHaveCount(3);

  await page.getByRole("tab", { name: "History" }).click();
  await page.getByRole("button", { name: "Restore Two notes" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Restore", exact: true })
    .click();

  for (const { page: tab } of [owner, editor]) {
    await tab.getByRole("tab", { name: "Objects" }).click();
    await expect(objectRows(tab, "Sticky note")).toHaveCount(2);
    await expect(objectRows(tab, "Sticky note: Third")).toHaveCount(0);
  }
});
