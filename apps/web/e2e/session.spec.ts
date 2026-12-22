import { expect, type Page } from "@playwright/test";
import { canvas, openBoard, person, test, type Person } from "./support";

/**
 * Three notes in a row at zoom 1 with the camera at the origin, so a note's middle on screen
 * is the canvas corner plus the note's middle. The start hint stays away on a board with notes.
 */
const NOTES = [
  { text: "Alpha", x: 80, y: 60 },
  { text: "Bravo", x: 320, y: 60 },
  { text: "Charlie", x: 560, y: 60 },
] as const;

async function twoEditors(browser: Parameters<typeof person>[0]) {
  const owner = await person(browser, "Olive");
  const guest = await person(browser, "Bea");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, guest.api, "editor");
  for (const note of NOTES)
    await owner.api.sticky(boardId, note.x, note.y, note.text);
  // A stored camera stops the first-open fit, so the notes stay where `clickNote` expects them.
  for (const { context } of [owner, guest])
    await context.addInitScript(
      (key) =>
        localStorage.setItem(key, JSON.stringify({ x: 0, y: 0, zoom: 1 })),
      `mirro.camera.${boardId}`,
    );
  return { owner, guest, boardId };
}

async function clickNote(
  page: Page,
  index: number,
  options: { button?: "left" | "right"; modifiers?: "Alt"[] } = {},
) {
  const note = NOTES[index];
  if (note === undefined) throw new Error("There is no such note.");
  await canvas(page).click({
    position: { x: note.x + 100, y: note.y + 100 },
    ...options,
  });
}

function rowOf(page: Page, text: string) {
  return page
    .getByRole("grid", { name: "Objects" })
    .getByRole("row", { name: new RegExp(`^Sticky note: ${text}`) });
}

async function open(...people: Person[]) {
  // The notes arrive over the socket, so each page waits for its rows.
  for (const { page } of people)
    await expect(
      page.getByRole("grid", { name: "Objects" }).getByRole("row"),
    ).not.toHaveCount(0);
}

test("dot voting caps each person's votes and shows the totals when it ends", async ({
  browser,
}) => {
  const { owner, guest, boardId } = await twoEditors(browser);
  await openBoard(owner.page, boardId);
  await openBoard(guest.page, boardId);
  await open(owner, guest);

  await owner.page.getByRole("button", { name: "Vote" }).click();
  await owner.page.getByLabel("Votes per person").fill("2");
  await owner.page.getByRole("button", { name: "Start voting" }).click();
  const banner = (page: Page) =>
    page.getByRole("status").filter({ hasText: /^Voting:/ });
  await expect(banner(owner.page)).toHaveText("Voting: 2 of 2 votes left");
  await expect(banner(guest.page)).toHaveText("Voting: 2 of 2 votes left");

  // The first two clicks place votes. The third has none left to place.
  await clickNote(guest.page, 0);
  await clickNote(guest.page, 1);
  await clickNote(guest.page, 2);
  await expect(banner(guest.page)).toHaveText("Voting: 0 of 2 votes left");
  await expect(rowOf(guest.page, "Alpha")).toContainText("Your votes: 1");
  await expect(rowOf(guest.page, "Bravo")).toContainText("Your votes: 1");
  await expect(rowOf(guest.page, "Charlie")).not.toContainText("Your votes");
  // Others see nothing of these votes before the round ends.
  await expect(banner(owner.page)).toHaveText("Voting: 2 of 2 votes left");
  await expect(rowOf(owner.page, "Alpha")).not.toContainText("vote");

  // A vote can be taken back from the menu, and the vote goes to another note.
  await clickNote(guest.page, 1, { button: "right" });
  await guest.page.getByRole("menuitem", { name: "Remove my vote" }).click();
  await expect(banner(guest.page)).toHaveText("Voting: 1 of 2 votes left");
  await clickNote(guest.page, 0);
  await expect(rowOf(guest.page, "Alpha")).toContainText("Your votes: 2");

  await clickNote(owner.page, 0);
  await owner.page.getByRole("button", { name: "End voting" }).click();
  for (const { page } of [owner, guest]) {
    await expect(
      page.getByRole("status").filter({ hasText: "Voting ended" }),
    ).toBeVisible();
    await expect(rowOf(page, "Alpha")).toContainText("3 votes");
    await expect(rowOf(page, "Bravo")).not.toContainText("vote");
    await expect(rowOf(page, "Charlie")).not.toContainText("vote");
  }
  // The notes with votes come first in the Objects panel.
  await expect(
    owner.page
      .getByRole("grid", { name: "Objects" })
      .getByRole("row", { name: /^Sticky note/ })
      .first(),
  ).toHaveAccessibleName(/^Sticky note: Alpha, 3 votes/);
});

test("a one minute timer counts down for everyone and ends with Time's up", async ({
  browser,
}) => {
  const { owner, guest, boardId } = await twoEditors(browser);
  // openBoard polls on the page clock, so these pages wait for the notes instead.
  for (const { page } of [owner, guest]) {
    await page.clock.install();
    await page.goto(`/b/${boardId}`);
  }
  await open(owner, guest);

  await owner.page.getByRole("button", { name: "Timer" }).click();
  await owner.page.getByText("1 min", { exact: true }).click();
  await owner.page.getByRole("button", { name: "Start timer" }).click();
  for (const { page } of [owner, guest])
    await expect(page.getByRole("timer", { name: "Time left" })).toHaveText(
      /^(1:00|0:5\d)$/,
    );

  for (const { page } of [owner, guest]) await page.clock.fastForward(61_000);
  for (const { page } of [owner, guest])
    await expect(
      page.getByRole("status").filter({ hasText: "Time's up" }),
    ).toBeVisible();
  // Five seconds later the pill goes away.
  for (const { page } of [owner, guest]) await page.clock.fastForward(6_000);
  for (const { page } of [owner, guest])
    await expect(page.getByText("Time's up")).toBeHidden();
});

test("a reaction on a note shows as a chip for everyone and toggles off", async ({
  browser,
}) => {
  const { owner, guest, boardId } = await twoEditors(browser);
  await openBoard(owner.page, boardId);
  await openBoard(guest.page, boardId);
  await open(owner, guest);

  await clickNote(owner.page, 0);
  await owner.page
    .getByRole("toolbar", { name: "Selection tools" })
    .getByRole("button", { name: "React" })
    .click();
  await owner.page.getByRole("button", { name: "Heart" }).click();
  await owner.page.keyboard.press("Escape");
  const chips = (page: Page) =>
    page.getByRole("group", { name: "Reactions on Alpha" });
  await expect(
    chips(guest.page).getByRole("button", { name: "Heart, 1" }),
  ).toHaveAttribute("aria-pressed", "false");

  // Alpha sits near the top, so its toolbar opens below it. It starts under the chips and stays on one row.
  await expect(
    chips(owner.page).getByRole("button", { name: "Heart, 1" }),
  ).toBeVisible();
  const toolbar = await owner.page
    .getByRole("toolbar", { name: "Selection tools" })
    .boundingBox();
  const row = await chips(owner.page).boundingBox();
  if (toolbar === null || row === null) throw new Error("A box is missing.");
  expect(toolbar.y).toBeGreaterThanOrEqual(row.y + row.height);
  expect(toolbar.height).toBeLessThan(60);

  await chips(guest.page).getByRole("button", { name: "Heart, 1" }).click();
  await expect(
    chips(owner.page).getByRole("button", { name: "Heart, 2" }),
  ).toBeVisible();
  await chips(guest.page).getByRole("button", { name: "Heart, 2" }).click();
  await expect(
    chips(owner.page).getByRole("button", { name: "Heart, 1" }),
  ).toBeVisible();
});
