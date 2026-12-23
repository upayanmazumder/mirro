import { expect, type BrowserContext, type Page } from "@playwright/test";
import {
  flashed,
  forgetFlashes,
  mounted,
  settled,
  watchFlashes,
} from "./flashes";
import { canvas, openBoard, person, test } from "./support";

/**
 * Each test watches the page for elements that mount and go again within 400 ms, as the QA probe does,
 * and expects none for the text under test.
 */

/** One note at zoom 1 with the camera at the origin, so its middle on screen is the canvas corner plus (180, 160). */
const NOTE = { text: "Plan", x: 80, y: 60 } as const;

async function stillCamera(context: BrowserContext, id: string) {
  await context.addInitScript(
    (key: string) =>
      localStorage.setItem(key, JSON.stringify({ x: 0, y: 0, zoom: 1 })),
    `mirro.camera.${id}`,
  );
}

/** Waits until the clock shows three different times, which takes two ticks. */
async function ticked(page: Page): Promise<void> {
  const clock = page.getByRole("timer", { name: "Time left" });
  const seen = new Set<string | null>();
  await expect
    .poll(async () => {
      seen.add(await clock.textContent());
      return seen.size;
    })
    .toBeGreaterThanOrEqual(3);
}

async function openPalette(page: Page) {
  await canvas(page).focus();
  await page.keyboard.press("ControlOrMeta+k");
  return page.getByRole("searchbox", { name: "Search boards and actions" });
}

test("the timer pill mounts once and stays while the clock runs", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  const guest = await person(browser, "Bea");
  for (const { context } of [owner, guest]) await watchFlashes(context);
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, guest.api, "editor");
  await owner.api.sticky(boardId, NOTE.x, NOTE.y, NOTE.text);
  await openBoard(owner.page, boardId);
  await openBoard(guest.page, boardId);

  await owner.page.getByRole("button", { name: "Timer" }).click();
  await owner.page.getByRole("button", { name: "Start timer" }).click();
  await expect(
    guest.page.getByRole("timer", { name: "Time left" }),
  ).toBeVisible();
  // Another banner comes and goes above the pill while the clock ticks.
  await owner.page.getByRole("button", { name: "Vote" }).click();
  await owner.page.getByRole("button", { name: "Start voting" }).click();
  await expect(guest.page.getByText(/Voting: 3 of 3/)).toBeVisible();
  await canvas(owner.page).getByRole("button", { name: "End voting" }).click();
  await expect(guest.page.getByText(/Voting ended/)).toBeVisible();
  // Then the owner types a comment, which re-renders the board page around the banners.
  await owner.page.getByRole("tab", { name: "Comments" }).click();
  await owner.page.getByLabel("New comment").pressSequentially("Looks good");
  await expect(owner.page.getByLabel("New comment")).toHaveValue("Looks good");
  // The clock keeps ticking while the board re-renders, so the pill has to survive a few ticks.
  await Promise.all([owner.page, guest.page].map(ticked));

  const pill = /^\d:\d\d\s*Stop timer$/;
  for (const { page } of [owner, guest]) {
    expect(await mounted(page, pill)).toHaveLength(1);
    expect(await flashed(page, /Stop timer/)).toEqual([]);
  }
});

test("the palette does not say nothing matches while the boards load", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  await watchFlashes(owner.context);
  const workspace = await owner.api.workspace();
  const first = await owner.api.board(workspace, "Sprint plan");
  await owner.api.board(workspace, "URL shortener design");
  await owner.api.sticky(first, NOTE.x, NOTE.y, NOTE.text);
  await openBoard(owner.page, first);

  const search = await openPalette(owner.page);
  await forgetFlashes(owner.page);
  await search.fill("url");
  await expect(
    owner.page.getByRole("menuitem", { name: /URL shortener design/ }),
  ).toBeVisible();
  await settled(owner.page);
  expect(await mounted(owner.page, /Nothing matches/)).toEqual([]);
  expect(await flashed(owner.page, /Nothing matches/)).toEqual([]);
});

test("going to another board through the palette does not flash the empty Objects list", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  await watchFlashes(owner.context);
  const workspace = await owner.api.workspace();
  const first = await owner.api.board(workspace, "Sprint plan");
  const second = await owner.api.board(workspace, "URL shortener design");
  for (const id of [first, second]) {
    await owner.api.sticky(id, NOTE.x, NOTE.y, `${NOTE.text} of ${id}`);
    await stillCamera(owner.context, id);
  }
  await openBoard(owner.page, first);
  await expect(
    owner.page.getByRole("row", { name: /^Sticky note: Plan of/ }),
  ).toBeVisible();

  const search = await openPalette(owner.page);
  await search.fill("url");
  await forgetFlashes(owner.page);
  await owner.page
    .getByRole("menuitem", { name: /URL shortener design/ })
    .click();
  await expect(
    owner.page.getByRole("row", { name: `Sticky note: Plan of ${second}` }),
  ).toBeVisible();
  await settled(owner.page);
  const empty = /Add a note and it shows up here/;
  expect(await mounted(owner.page, empty)).toEqual([]);
  expect(await flashed(owner.page, empty)).toEqual([]);
});

test("the request list never says nothing yet while the first request is on its way", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.sticky(boardId, NOTE.x, NOTE.y, NOTE.text);
  await openBoard(owner.page, boardId);
  await owner.page.getByRole("tab", { name: "AI" }).click();
  await expect(
    owner.page.getByText("Nothing yet. Ask Mo to start."),
  ).toBeVisible();

  // The request waits for a moment, so the page shows the time between the press and the answer.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await owner.page.route(/\/ai-jobs$/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await held;
    return route.fallback();
  });
  await owner.page.getByRole("button", { name: "Summarize board" }).click();
  await expect(
    owner.page
      .getByRole("status")
      .filter({ hasText: "Loading your requests." }),
  ).toBeAttached();
  await expect(
    owner.page.getByText("Nothing yet. Ask Mo to start."),
  ).toBeHidden();
  release();
  await expect(
    owner.page
      .getByRole("list", { name: "Recent requests" })
      .getByRole("listitem")
      .first(),
  ).toBeVisible();
  await expect(
    owner.page.getByText("Nothing yet. Ask Mo to start."),
  ).toBeHidden();
});

test("an editor is told when someone deletes the note they are typing in", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  const guest = await person(browser, "Bea");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, guest.api, "editor");
  await owner.api.sticky(boardId, NOTE.x, NOTE.y, NOTE.text);
  // A second note keeps the start hint, which covers the top left, away from the first.
  await owner.api.sticky(boardId, 560, 60, "Other");
  for (const { context } of [owner, guest]) await stillCamera(context, boardId);
  await openBoard(owner.page, boardId);
  await openBoard(guest.page, boardId);
  // The note arrives over the socket, so each page waits for its row.
  for (const { page } of [owner, guest])
    await expect(
      page.getByRole("row", { name: /^Sticky note: Plan/ }),
    ).toBeVisible();
  const middle = { x: NOTE.x + 100, y: NOTE.y + 100 };

  await canvas(guest.page).click({ position: middle });
  await guest.page.keyboard.press("Enter");
  const editor = guest.page.getByRole("textbox", { name: "Object text" });
  await expect(editor).toBeFocused();
  await editor.pressSequentially(" and more");

  await canvas(owner.page).click({ position: middle });
  await owner.page.keyboard.press("Delete");

  await expect(
    guest.page.getByText("Someone deleted this note."),
  ).toBeVisible();
  await expect(editor).toBeHidden();
  await guest.page.getByRole("tab", { name: "Objects" }).click();
  await expect(
    guest.page
      .getByRole("grid", { name: "Objects" })
      .getByRole("row", { name: /^Sticky note: Plan/ }),
  ).toHaveCount(0);
  // The owner, who deleted it, sees no message.
  await expect(owner.page.getByText("Someone deleted this note.")).toBeHidden();
});
