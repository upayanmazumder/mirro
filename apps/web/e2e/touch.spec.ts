import { expect, type Page } from "@playwright/test";
import { canvas, openBoard, person, test } from "./support";

const PHONE = {
  viewport: { width: 375, height: 740 },
  hasTouch: true,
  isMobile: true,
  reducedMotion: "reduce",
} as const;

/** The app opens the menu after a finger rests this long. */
const LONG_PRESS_MS = 500;

interface Touch {
  x: number;
  y: number;
  id: number;
}

/** Playwright has no long press or pinch, so the test sends raw touch events to the page. */
async function touches(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (
    type: "touchStart" | "touchMove" | "touchEnd",
    points: Touch[],
  ) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map((point) => ({ ...point, force: 1 })),
    });
  return { send };
}

test("on a phone, Panels opens the sheet, a long press opens the menu, and two fingers zoom", async ({
  browser,
}) => {
  const { page, api } = await person(browser, "Phone", PHONE);
  const boardId = await api.board(await api.workspace());
  await api.sticky(boardId, 0, 0, "Hold me");
  await openBoard(page, boardId);
  // The long press is a timer, so the test moves the clock instead of sleeping.
  // The clock comes after the board opens, because the open waits on animation frames.
  await page.clock.install();

  // The header keeps only the back button, the name, the people, and the settings gear.
  await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share" })).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Notifications" }),
  ).toBeHidden();
  await expect(page.getByRole("button", { name: "Ask Mo" })).toBeHidden();

  await page.getByRole("button", { name: "Panels" }).tap();
  const sheet = page.getByRole("dialog", { name: "Panels" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("tab", { name: "Objects" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  await page.getByRole("button", { name: "Fit the board" }).tap();
  const box = await canvas(page).boundingBox();
  if (box === null) throw new Error("The canvas has no box.");
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const { send } = await touches(page);

  // A press that ends early is a tap, so it opens no menu.
  await send("touchStart", [{ ...middle, id: 1 }]);
  await send("touchEnd", []);
  await page.clock.runFor(LONG_PRESS_MS + 200);
  await expect(page.getByRole("menu")).toBeHidden();

  await send("touchStart", [{ ...middle, id: 1 }]);
  await page.clock.runFor(LONG_PRESS_MS + 200);
  await send("touchEnd", []);
  await expect(
    page.getByRole("menu", { name: "Selection actions" }),
  ).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
  await expect(
    page.getByRole("toolbar", { name: "Selection tools" }),
  ).toBeHidden();
  await page.keyboard.press("Escape");

  // textContent() waits for the element until the 2 minute test timeout, so a page that left the board
  // (for example one that shows an error page) hung the run. This wait fails in seconds and the report shows the page.
  const zoom = page.getByLabel("Zoom level");
  await expect(zoom).toBeVisible();
  const before = Number.parseInt((await zoom.textContent()) ?? "0", 10);
  const left = { x: middle.x - 40, y: middle.y };
  const right = { x: middle.x + 40, y: middle.y };
  await send("touchStart", [
    { ...left, id: 1 },
    { ...right, id: 2 },
  ]);
  await send("touchMove", [
    { x: left.x - 40, y: left.y, id: 1 },
    { x: right.x + 40, y: right.y, id: 2 },
  ]);
  await send("touchEnd", []);
  await expect
    .poll(async () => Number.parseInt((await zoom.textContent()) ?? "0", 10))
    .toBeGreaterThan(before);
});

for (const width of [320, 360, 390]) {
  test(`at ${width} px, the board header does not overflow and the settings menu reaches Share and Notifications`, async ({
    browser,
  }) => {
    const { page, api } = await person(browser, "Phone", {
      ...PHONE,
      viewport: { width, height: 740 },
    });
    const boardId = await api.board(await api.workspace());
    await openBoard(page, boardId);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Settings" }).tap();
    await page.getByRole("menuitem", { name: "Share" }).tap();
    await expect(page.getByRole("dialog", { name: /^Share / })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Settings" }).tap();
    // The check of a toggle sits at the end of its row, so its icon lines up with the other rows.
    const iconX = async (role: "menuitem" | "menuitemcheckbox", name: string) =>
      (
        await page
          .getByRole(role, { name })
          .locator("svg")
          .first()
          .boundingBox()
      )?.x;
    expect(await iconX("menuitemcheckbox", "High contrast")).toBe(
      await iconX("menuitem", "Edit profile"),
    );
    await page.getByRole("menuitem", { name: "Notifications" }).tap();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(
      page.getByRole("heading", { name: "Notifications" }).first(),
    ).toBeVisible();
  });
}

/** The tools that wait in More on a phone, with the type of the object that each one draws. */
const SHEET_TOOLS = [
  ["Rectangle", "rect"],
  ["Ellipse", "ellipse"],
  ["Text", "text"],
  ["Connector", "connector"],
  ["Frame", "frame"],
  ["Pen", "path"],
] as const;

for (const width of [320, 360, 390]) {
  test(`at ${width} px, More picks each drawing tool, the dock shows it, and a finger draws with it`, async ({
    browser,
  }) => {
    const { page, api } = await person(browser, "Phone", {
      ...PHONE,
      viewport: { width, height: 740 },
    });
    // The start hint covers the top of the canvas, and this test draws there.
    await page.addInitScript(() =>
      localStorage.setItem("mirro.hint.start", "done"),
    );
    const boardId = await api.board(await api.workspace());
    await openBoard(page, boardId);
    const box = await canvas(page).boundingBox();
    if (box === null) throw new Error("The canvas has no box.");
    const { send } = await touches(page);
    const dock = page.getByRole("radiogroup", { name: "Tools" });

    for (const [index, [name]] of SHEET_TOOLS.entries()) {
      await page.getByRole("button", { name: "More" }).tap();
      const sheet = page.getByRole("dialog", { name: "More" });
      const pick = sheet.getByRole("radio", { name });
      const size = await pick.boundingBox();
      expect(size?.width).toBeGreaterThanOrEqual(44);
      expect(size?.height).toBeGreaterThanOrEqual(44);
      await pick.tap();
      await expect(sheet).toBeHidden();
      await expect(dock.getByRole("radio", { name })).toBeChecked();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      const docked = await dock.boundingBox();
      expect(docked?.x).toBeGreaterThanOrEqual(0);
      expect((docked?.x ?? 0) + (docked?.width ?? 0)).toBeLessThanOrEqual(
        width,
      );

      // Each tool draws on its own row, so no object lands on another.
      const y = box.y + 120 + index * 70;
      const x = box.x + box.width / 2 - 60;
      await send("touchStart", [{ x, y, id: 1 }]);
      for (let step = 1; step <= 6; step++)
        await send("touchMove", [{ x: x + step * 20, y: y + step * 6, id: 1 }]);
      await send("touchEnd", []);
      if (name === "Text") {
        await page.keyboard.type("Hello");
        await page.keyboard.press("Escape");
      }
      // A drawn shape hands the dock back to Select. A pen keeps drawing until another tool is picked.
      if (name !== "Pen")
        await expect(dock.getByRole("radio", { name: "Select" })).toBeChecked();
    }

    await expect
      .poll(async () =>
        (await api.objects(boardId)).map((object) => object.type).sort(),
      )
      .toEqual(SHEET_TOOLS.map(([, type]) => type).sort());
  });
}

test("on a phone, More starts a vote and a timer for editors", async ({
  browser,
}) => {
  const { page, api } = await person(browser, "Phone", PHONE);
  const boardId = await api.board(await api.workspace());
  await api.sticky(boardId, 0, 0, "Vote on me");
  await openBoard(page, boardId);

  // The dock keeps four buttons and Panels. Vote and Timer wait in More.
  await expect(page.getByRole("button", { name: "Vote" })).toBeHidden();
  await page.getByRole("button", { name: "More" }).tap();
  await page.getByRole("button", { name: "Start voting" }).tap();
  await expect(
    page.getByRole("status").filter({ hasText: /^Voting:/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "More" }).tap();
  await page.getByRole("button", { name: "Start timer" }).tap();
  await expect(page.getByRole("timer", { name: "Time left" })).toBeVisible();
});
