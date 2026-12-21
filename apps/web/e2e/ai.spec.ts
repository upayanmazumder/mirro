import { expect } from "@playwright/test";
import { addSticky, objectRows, openBoard, person, test } from "./support";

test("a cluster job shows for everyone, and undo for everyone removes it", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  const other = await person(browser, "Other");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, other.api, "editor");
  const notes = [
    "Faster builds",
    "Cache the tests",
    "Hire a designer",
    "Brand refresh",
  ];
  await openBoard(owner.page, boardId);
  await openBoard(other.page, boardId);
  for (const text of notes) await addSticky(owner.page, text);

  const page = owner.page;
  const objects = page.getByRole("grid", { name: "Objects" });
  // The list replaces the selection on a plain click, so Control adds each note to it.
  for (const text of notes)
    await objects
      .getByRole("row", { name: `Sticky note: ${text}` })
      .click({ modifiers: ["ControlOrMeta"] });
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
