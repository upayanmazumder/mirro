import { expect, type Locator, type Page } from "@playwright/test";
import { canvas, openBoard, person, test } from "./support";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("The element has no box.");
  return box;
}

function intersects(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

const dock = (page: Page) => page.locator('[aria-label="Tools"]').locator("..");
const zoom = (page: Page) => page.getByRole("group", { name: "Zoom" });
const map = (page: Page) =>
  page.getByRole("application", { name: "Board map" }).locator("..");

test("the tool dock and the zoom controls never cover each other", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.sticky(boardId, 80, 60, "Alpha");
  const { page } = owner;
  await page.setViewportSize({ width: 1280, height: 720 });
  await openBoard(page, boardId);
  const panel = (name: "Close" | "Open") =>
    page.getByRole("button", { name: `${name} the side panel` });

  const sizes = [
    [320, 700],
    [375, 740],
    [768, 700],
    [900, 700],
    [980, 700],
    [1024, 700],
    [1280, 720],
    [1600, 800],
    [2560, 900],
  ] as const;
  for (const state of ["open", "closed"] as const) {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      // The layout switches one frame after a resize. Until then the old panel button is still there.
      // The e2e TypeScript lib has no Promise.withResolvers, so this uses the executor form.
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      if (state === "closed" && (await panel("Close").isVisible()))
        await panel("Close").click();
      if (state === "open" && (await panel("Open").isVisible()))
        await panel("Open").click();
      const where = `${width}x${height} with the panel ${state}`;
      const canvasBox = await boxOf(canvas(page));
      const tools = await boxOf(dock(page));
      const controls = await boxOf(zoom(page));
      expect(intersects(tools, controls), where).toBe(false);
      expect(tools.x, where).toBeGreaterThanOrEqual(canvasBox.x);
      expect(tools.x + tools.width, where).toBeLessThanOrEqual(
        canvasBox.x + canvasBox.width,
      );
      if ((await map(page).count()) > 0) {
        const overview = await boxOf(map(page));
        expect(intersects(overview, controls), where).toBe(false);
        expect(intersects(overview, tools), where).toBe(false);
      }
    }
  }
});

test("voting, the timer, and the follow bar stack at the top without overlapping", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  const guest = await person(browser, "Bea");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, guest.api, "editor");
  // The note sits under the middle of the banners, where the selection toolbar would go above it.
  await owner.api.sticky(boardId, 370, 90, "Alpha");
  await owner.context.addInitScript(
    (key) => localStorage.setItem(key, JSON.stringify({ x: 0, y: 0, zoom: 1 })),
    `mirro.camera.${boardId}`,
  );
  const { page } = guest;
  await page.setViewportSize({ width: 1280, height: 720 });
  await owner.page.setViewportSize({ width: 1280, height: 720 });
  await openBoard(owner.page, boardId);
  await openBoard(page, boardId);

  await owner.page.getByRole("button", { name: "Vote" }).click();
  await owner.page.getByRole("button", { name: "Start voting" }).click();
  await owner.page.getByRole("button", { name: "Timer" }).click();
  await owner.page.getByRole("button", { name: "Start timer" }).click();
  await page.getByRole("button", { name: "Follow Olive" }).click();

  // Each text sits in its own pill, so the pill is the parent of the text.
  const pills = [
    page.getByRole("status").filter({ hasText: /^Voting:/ }),
    page.getByRole("timer", { name: "Time left" }),
    page.getByRole("status").filter({ hasText: "Following Olive" }),
  ].map((text) => text.locator(".."));
  const boxes: Box[] = [];
  for (const pill of pills) {
    await expect(pill).toBeVisible();
    boxes.push(await boxOf(pill));
  }
  for (let a = 0; a < boxes.length; a += 1)
    for (let b = a + 1; b < boxes.length; b += 1)
      expect(
        intersects(boxes[a] as Box, boxes[b] as Box),
        `banner ${a} and ${b}`,
      ).toBe(false);

  // A note under the banners gets its toolbar below it instead of over them.
  // Voting ends first, because a click on a note casts a vote while it runs.
  await owner.page.getByRole("button", { name: "End voting" }).click();
  await canvas(owner.page).click({ position: { x: 470, y: 240 } });
  const toolbar = owner.page.getByRole("toolbar", { name: "Selection tools" });
  await expect(toolbar).toBeVisible();
  const stackBox = await boxOf(owner.page.locator("[data-top-stack]"));
  const note = { x: 370, y: 90, width: 200, height: 200 };
  const canvasBox = await boxOf(canvas(owner.page));
  // The test is only meaningful if the toolbar would have gone over the banners.
  expect(stackBox.x).toBeLessThan(canvasBox.x + note.x + note.width / 2);
  expect(stackBox.x + stackBox.width).toBeGreaterThan(
    canvasBox.x + note.x + note.width / 2,
  );
  const bar = await boxOf(toolbar);
  expect(intersects(bar, stackBox)).toBe(false);
  expect(bar.y).toBeGreaterThanOrEqual(canvasBox.y + note.y + note.height);
});

test("a new note goes to the middle without covering the one before it, and never shows the toolbar", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.sticky(boardId, 9000, 9000, "Far away");
  const { page } = owner;
  await openBoard(page, boardId);

  // Count each time the toolbar mounts, because a flash is shorter than a poll.
  await page.evaluate(() => {
    const seen = { mounted: 0 };
    (window as unknown as { toolbarSeen: typeof seen }).toolbarSeen = seen;
    new MutationObserver(() => {
      if (document.querySelector('[aria-label="Selection tools"]') !== null)
        seen.mounted += 1;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const toolbarMounts = () =>
    page.evaluate(
      () =>
        (window as unknown as { toolbarSeen: { mounted: number } }).toolbarSeen
          .mounted,
    );
  for (const text of ["One", "Two"]) {
    await canvas(page).focus();
    await page.keyboard.press("Escape");
    const before = await toolbarMounts();
    await page.keyboard.press("s");
    await page.keyboard.press("Enter");
    const editor = page.getByRole("textbox", { name: "Object text" });
    await expect(editor).toBeFocused();
    await editor.pressSequentially(text);
    // The toolbar belongs to the selection, so it waits until the editor closes.
    expect(await toolbarMounts()).toBe(before);
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("toolbar", { name: "Selection tools" }),
    ).toBeVisible();
  }

  // A note reaches the server before its text does, so wait for both texts.
  await expect
    .poll(async () =>
      (await owner.api.objects(boardId)).map((object) => object.text).sort(),
    )
    .toEqual(["Far away", "One", "Two"]);
  const objects = await owner.api.objects(boardId);
  const one = objects.find((object) => object.text === "One");
  const two = objects.find((object) => object.text === "Two");
  expect(two?.x).toBe((one?.x ?? 0) + 16);
  expect(two?.y).toBe((one?.y ?? 0) + 16);
});

test("editing an existing note puts the caret at the end", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.sticky(boardId, 100, 100, "editing note");
  const { page } = owner;
  await owner.context.addInitScript(
    (key) => localStorage.setItem(key, JSON.stringify({ x: 0, y: 0, zoom: 1 })),
    `mirro.camera.${boardId}`,
  );
  await openBoard(page, boardId);
  // The start hint covers the top left, so the click goes to the lower half of the note.
  await canvas(page).click({ position: { x: 250, y: 280 } });
  await page.keyboard.press("Enter");
  const editor = page.getByRole("textbox", { name: "Object text" });
  await expect(editor).toBeFocused();
  await page.keyboard.type("!");
  await expect(editor).toHaveValue("editing note!");
  await expect(
    page.getByRole("toolbar", { name: "Selection tools" }),
  ).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("toolbar", { name: "Selection tools" }),
  ).toBeVisible();
});
