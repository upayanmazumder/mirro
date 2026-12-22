import { expect } from "@playwright/test";
import { expectReplica, snapshot, syncedSnapshot } from "./document";
import { addSticky, objectRows, openBoard, person, test } from "./support";

test("restoring a version brings both people back to it", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  const editor = await person(browser, "Editor");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, editor.api, "editor");
  await openBoard(owner.page, boardId);
  await openBoard(editor.page, boardId);
  await addSticky(owner.page, "First");
  await addSticky(owner.page, "Second");
  await expect(objectRows(editor.page, "Sticky note")).toHaveCount(2);

  const saved = await syncedSnapshot(owner.page, owner.api, boardId);
  const page = owner.page;
  await page.getByRole("tab", { name: "History" }).click();
  await page.getByRole("button", { name: "Save version" }).click();
  await page.getByLabel("Version name").fill("Two notes");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Saved versions" }),
  ).toContainText("Two notes");

  await addSticky(editor.page, "Third");
  await page.getByRole("tab", { name: "Objects" }).click();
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
    await expectReplica(tab, boardId, saved);
  }
  await expect
    .poll(async () => snapshot(await owner.api.objects(boardId)))
    .toEqual(saved);
});

test("the restore dialog previews both boards, and Undo brings back the board from before", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  const boardId = await owner.api.board(await owner.api.workspace());
  const page = owner.page;
  await openBoard(page, boardId);
  await addSticky(page, "Keep");
  await addSticky(page, "Remove");
  await syncedSnapshot(page, owner.api, boardId);

  await page.getByRole("tab", { name: "History" }).click();
  await page.getByRole("button", { name: "Save version" }).click();
  await page.getByLabel("Version name").fill("Before cleanup");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Saved versions" }),
  ).toContainText("Before cleanup");

  await page.getByRole("tab", { name: "Objects" }).click();
  const row = page
    .getByRole("grid", { name: "Objects" })
    .getByRole("row", { name: "Sticky note: Remove", exact: true });
  await row.click();
  await row.press("Enter");
  await page.keyboard.press("Delete");
  await expect(objectRows(page, "Sticky note")).toHaveCount(1);
  const afterDelete = await syncedSnapshot(page, owner.api, boardId);

  await page.getByRole("tab", { name: "History" }).click();
  await page.getByRole("button", { name: "Restore Before cleanup" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Restore “Before cleanup”?",
  });
  await expect(dialog.getByText("Now", { exact: true })).toBeVisible();
  const previews = dialog.locator("figure canvas");
  await expect(previews).toHaveCount(2);
  // The version preview paints after its objects load, so the pictures differ once both have drawn.
  await expect
    .poll(() =>
      previews.evaluateAll((canvases) => {
        const [now, saved] = (canvases as HTMLCanvasElement[]).map((canvas) =>
          canvas.toDataURL(),
        );
        return now !== saved;
      }),
    )
    .toBe(true);
  await dialog.getByRole("button", { name: "Restore", exact: true }).click();

  const toast = page.getByRole("alertdialog").filter({
    hasText: "Version restored",
  });
  await page.getByRole("tab", { name: "Objects" }).click();
  await expect(objectRows(page, "Sticky note")).toHaveCount(2);
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(objectRows(page, "Sticky note")).toHaveCount(1);
  await expect(objectRows(page, "Sticky note: Remove")).toHaveCount(0);
  await expect
    .poll(async () => snapshot(await owner.api.objects(boardId)))
    .toEqual(afterDelete);
});
