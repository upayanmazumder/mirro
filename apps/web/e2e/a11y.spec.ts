import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { addSticky, canvas, openBoard, person, test } from "./support";

async function seriousIssues(page: Page): Promise<string[]> {
  // A dialog that is still fading in has partly transparent text, which axe reports as low contrast.
  // Looping animations, such as Mo's blink, never finish, so only finite ones are awaited.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== "running" ||
          animation.effect?.getTiming().iterations === Infinity,
      ),
  );
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter(({ impact }) => impact === "serious" || impact === "critical")
    .map(
      ({ id, help, nodes }) =>
        `${id}: ${help} at ${nodes.map((node) => node.target.join(" ")).join(", ")}`,
    );
}

test("the welcome, sign-in, and sign-up pages have no serious axe issues in light and dark", async ({
  browser,
}) => {
  for (const colorScheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(/\/welcome$/);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Think out loud on one shared board.",
      }),
    ).toBeVisible();
    await page
      .getByRole("heading", { name: "Start from a template" })
      .scrollIntoViewIfNeeded();
    expect(await seriousIssues(page)).toEqual([]);

    await page
      .getByRole("link", { name: "Try the demo board" })
      .first()
      .click();
    await expect(page).toHaveURL(/\/login\?.*demo=editor/);
    await expect(page.getByLabel("Email")).toHaveValue("editor@mirro.demo");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeFocused();
    expect(await seriousIssues(page)).toEqual([]);

    await page.goto("/signup");
    await expect(page.getByLabel("Name")).toBeVisible();
    expect(await seriousIssues(page)).toEqual([]);
    await context.close();
  }
});

test("the login page and a board have no serious axe issues", async ({
  browser,
  page,
}) => {
  await page.goto("/login");
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(await seriousIssues(page)).toEqual([]);

  const owner = await person(browser, "Owner");
  const workspaceId = await owner.api.workspace();
  const boardId = await owner.api.board(workspaceId);
  await openBoard(owner.page, boardId);
  expect(await seriousIssues(owner.page)).toEqual([]);
});

test("the home page and the workspace page have no serious axe issues in either theme", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  const workspaceId = await owner.api.workspace();
  const boardId = await owner.api.board(workspaceId);
  const { page } = owner;
  // Opening the board first fills the recent boards on the home page.
  await openBoard(page, boardId);

  for (const theme of ["light", "dark"]) {
    await page.evaluate(
      (choice) => localStorage.setItem("mirro.theme", choice),
      theme,
    );
    await page.goto("/");
    await expect(
      page
        .getByRole("region", { name: "Recent boards" })
        .getByRole("link", { name: "E2E board" }),
    ).toBeVisible();
    expect(await seriousIssues(page)).toEqual([]);

    await page.goto(`/w/${workspaceId}`);
    await expect(page.getByRole("link", { name: "E2E board" })).toBeVisible();
    expect(await seriousIssues(page)).toEqual([]);
  }
});

test("the board page has no serious axe issues in light and dark, on a wide screen and a phone", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  const boardId = await owner.api.board(await owner.api.workspace());
  const { page } = owner;
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(
      (value) => localStorage.setItem("mirro.theme", value),
      theme,
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBoard(page, boardId);
    await expect(
      page.getByRole("heading", { name: "Your board is ready" }),
    ).toBeVisible();
    await expect(page.locator('[aria-label="Tools"]')).toBeVisible();
    expect(await seriousIssues(page)).toEqual([]);

    await page.setViewportSize({ width: 375, height: 740 });
    await page.getByRole("button", { name: "Panels" }).click();
    await expect(page.getByRole("dialog", { name: "Panels" })).toBeVisible();
    expect(await seriousIssues(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Panels" })).toBeHidden();
  }
});

test("the command palette and the account menu have no serious axe issues and give focus back", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  await owner.api.workspace();
  const { page } = owner;
  await page.goto("/");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(
      (choice) => localStorage.setItem("mirro.theme", choice),
      theme,
    );
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /^Good to see you/ }),
    ).toBeVisible();

    const search = page.getByRole("button", { name: "Search", exact: true });
    await search.focus();
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog", { name: "Find anything" });
    await expect(palette).toBeVisible();
    await expect(
      palette.getByRole("searchbox", { name: "Search boards and actions" }),
    ).toBeFocused();
    expect(await seriousIssues(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
    await expect(search).toBeFocused();

    const account = page.getByRole("button", { name: "Account" });
    await account.click();
    await page.getByRole("menuitem", { name: "Theme" }).hover();
    await expect(
      page.getByRole("menuitemradio", { name: "Dark" }),
    ).toBeVisible();
    expect(await seriousIssues(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu", { name: "Account" })).toBeHidden();
    await expect(account).toBeFocused();
  }
});

test("the keyboard alone can add, select, move, and undo a sticky note", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  const boardId = await owner.api.board(await owner.api.workspace());
  const { page } = owner;
  await openBoard(page, boardId);

  await addSticky(page, "Typed");
  // Yjs reads the real clock when it merges edits, so a fake clock cannot move the merge window.
  const typedAt = await page.evaluate(() => Date.now());
  const objects = page.getByRole("grid", { name: "Objects" });
  const row = objects.getByRole("row", { name: "Sticky note: Typed" });
  await expect(row).toBeVisible();

  await canvas(page).focus();
  await page.keyboard.press("Escape");
  await row.focus();
  await page.keyboard.press("Space");
  await expect(row).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(canvas(page)).toBeFocused();

  const x = async () =>
    (
      await owner.api.get<{ objects: { x: number }[] }>(
        `/api/boards/${boardId}/objects`,
      )
    ).objects[0]?.x;
  const before = await x();
  // Edits closer than 400 ms join one undo step. The move waits until that window has passed.
  await page.waitForFunction((at) => Date.now() - at > 400, typedAt);
  await page.keyboard.press("ArrowRight");
  await expect.poll(x).toBe((before ?? 0) + 8);
  await page.keyboard.press("Control+z");
  await expect.poll(x).toBe(before);
});
