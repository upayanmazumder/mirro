import { expect } from "@playwright/test";
import { expectReplica, snapshot, syncedSnapshot } from "./document";
import {
  addSticky,
  canvas,
  objectRows,
  openBoard,
  person,
  test,
} from "./support";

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

  const before = await syncedSnapshot(owner.page, owner.api, boardId);
  const page = owner.page;
  await canvas(page).focus();
  await page.keyboard.press("Escape");
  const objects = page.getByRole("grid", { name: "Objects" });
  // The list replaces the selection on a plain click, so Control adds each note to it.
  for (const text of notes)
    await objects
      .getByRole("row", { name: `Sticky note: ${text}` })
      .click({ modifiers: ["ControlOrMeta"] });
  await page.getByRole("tab", { name: "AI" }).click();
  await expect(
    page.getByText("4 objects are selected.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cluster selected notes" }).click();
  await expect(page.getByText("Done", { exact: true })).toBeVisible({
    timeout: 60_000,
  });

  await expect(objectRows(other.page, "Frame").first()).toBeVisible();
  const arranged = snapshot(await owner.api.objects(boardId));
  await expectReplica(other.page, boardId, arranged);
  await page
    .getByRole("list", { name: "Recent requests" })
    .getByRole("button", { name: "Undo for everyone" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: /^Undid/ }),
  ).toBeVisible();
  for (const { page: tab } of [owner, other]) {
    await tab.getByRole("tab", { name: "Objects" }).click();
    await expect(objectRows(tab, "Frame")).toHaveCount(0);
    await expect(objectRows(tab, "Sticky note")).toHaveCount(notes.length);
    await expectReplica(tab, boardId, before);
  }
  await expect
    .poll(async () => snapshot(await owner.api.objects(boardId)))
    .toEqual(before);
});

test("the result bar names what Mo changed, and its undo puts the notes back", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  const boardId = await owner.api.board(await owner.api.workspace());
  const notes = [
    "Ship on Friday",
    "Fix the tests",
    "Plan the demo",
    "Book a room",
  ];
  const page = owner.page;
  await openBoard(page, boardId);
  for (const text of notes) await addSticky(page, text);
  const before = await syncedSnapshot(page, owner.api, boardId);

  await canvas(page).focus();
  await page.keyboard.press("Escape");
  const objects = page.getByRole("grid", { name: "Objects" });
  for (const text of notes)
    await objects
      .getByRole("row", { name: `Sticky note: ${text}` })
      .click({ modifiers: ["ControlOrMeta"] });
  await page.getByRole("tab", { name: "AI" }).click();
  await expect(
    page.getByText("4 objects are selected.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cluster selected notes" }).click();

  const bar = page.getByRole("region", { name: "Mo's changes" });
  await expect(bar).toContainText("Mo grouped your notes: 4 notes changed", {
    timeout: 60_000,
  });
  await bar.getByRole("button", { name: "Undo for everyone" }).click();
  await expect(bar).toHaveCount(0);
  await page.getByRole("tab", { name: "Objects" }).click();
  await expect(objectRows(page, "Frame")).toHaveCount(0);
  await expect
    .poll(async () => snapshot(await owner.api.objects(boardId)))
    .toEqual(before);
});
