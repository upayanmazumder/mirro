import { expect, test } from "@playwright/test";
import { objectRows, openBoard, person } from "./support";

test("a cluster job shows for everyone, and undo for everyone removes it", async ({
  browser,
  request,
}) => {
  const owner = await person(browser, request, "Owner");
  const other = await person(browser, request, "Other");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, other.api, "editor");
  const notes = [
    "Faster builds",
    "Cache the tests",
    "Hire a designer",
    "Brand refresh",
  ];
  for (const [index, text] of notes.entries())
    await owner.api.sticky(boardId, index * 240, 0, text);
  await openBoard(owner.page, boardId);
  await openBoard(other.page, boardId);

  const page = owner.page;
  const objects = page.getByRole("grid", { name: "Objects" });
  for (const text of notes)
    await objects.getByRole("row", { name: `Sticky note: ${text}` }).click();
  await page.getByRole("tab", { name: "AI" }).click();
  await page.getByRole("button", { name: "Cluster selected notes" }).click();
  await expect(page.getByText("Done", { exact: true })).toBeVisible({
    timeout: 60_000,
  });

  await expect(objectRows(other.page, "Frame").first()).toBeVisible();
  await page.getByRole("button", { name: "Undo for everyone" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: /^Undid/ }),
  ).toBeVisible();
  for (const { page: tab } of [owner, other]) {
    await tab.getByRole("tab", { name: "Objects" }).click();
    await expect(objectRows(tab, "Frame")).toHaveCount(0);
    await expect(objectRows(tab, "Sticky note")).toHaveCount(notes.length);
  }
});
