import { expect, type Page } from "@playwright/test";
import {
  BOARD_READY,
  expectTokenExpired,
  nextAccessToken,
  PASSWORD,
  person,
  test,
} from "./support";

const home = (page: Page) =>
  page.getByRole("heading", { name: /^Good to see you/ });

/** Sign out sits in the account menu. */
async function signOut(page: Page) {
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}

test("a request after the access token expires refreshes in place", async ({
  browser,
}) => {
  const { api, page } = await person(browser, "Ada");
  await page.goto("/");
  await signOut(page);
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill(api.account.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  const token = nextAccessToken(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(home(page)).toBeVisible();
  await expectTokenExpired(page, await token);
  const refreshed = page.waitForResponse(
    (response) => response.url().endsWith("/api/auth/refresh") && response.ok(),
  );
  await page.getByRole("button", { name: "New workspace" }).click();
  await page.getByLabel("Workspace name").fill("After expiry");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await refreshed;
  await expect(page).toHaveURL(/\/w\//);
  await expect(page).not.toHaveURL(/\/login/);
});

test("two tabs refresh at the same time and both stay signed in", async ({
  browser,
}) => {
  const { context, page } = await person(browser, "Bea");
  const other = await context.newPage();
  const pageToken = nextAccessToken(page);
  const otherToken = nextAccessToken(other);
  await Promise.all([page.goto("/"), other.goto("/")]);
  await Promise.all([
    expectTokenExpired(page, await pageToken),
    expectTokenExpired(other, await otherToken),
  ]);
  await Promise.all([page.reload(), other.reload()]);
  for (const tab of [page, other]) {
    await expect(home(tab)).toBeVisible();
    await expect(tab).not.toHaveURL(/\/login/);
  }
});

test("signing out in one tab signs out the other tab and closes its socket", async ({
  browser,
}) => {
  const { api, context, page } = await person(browser, "Cy");
  const boardId = await api.board(await api.workspace());
  const board = await context.newPage();
  const socket = board.waitForEvent("websocket", (ws) =>
    ws.url().includes(`/v1/boards/${boardId}`),
  );
  await board.goto(`/b/${boardId}`);
  const ws = await socket;
  await page.goto("/");
  await signOut(page);
  await expect(page).toHaveURL(/\/login/);
  await expect(board).toHaveURL(/\/login/);
  await expect.poll(() => ws.isClosed()).toBe(true);
});

test("signing up opens the Welcome to Mirro board without the start hint", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/signup");
  await page.getByLabel("Name").fill("Wen Welcome");
  await page.getByLabel("Email").fill(`wen-${Date.now()}@e2e.mirro.test`);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/b\//);
  await expect(page).toHaveTitle("Welcome to Mirro · Mirro");
  await page.waitForFunction(
    (mark) => performance.getEntriesByName(mark).length > 0,
    BOARD_READY,
  );
  await page.getByRole("tab", { name: "Objects" }).click();
  // The welcome board has one frame and eight notes. The grid adds a header row.
  await expect(
    page.getByRole("grid", { name: "Objects" }).getByRole("row"),
  ).toHaveCount(10);
  await expect(
    page.getByRole("heading", { name: "Your board is ready" }),
  ).toHaveCount(0);
  await page.screenshot({
    path: "/tmp/mirro-review/step16/after-signup.png",
  });
});
