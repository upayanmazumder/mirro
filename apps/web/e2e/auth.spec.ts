import { expect, type Page } from "@playwright/test";
import { PASSWORD, person, test } from "./support";

/** The e2e stack issues access tokens for 5 s. */
const PAST_TOKEN_LIFE_MS = 6_000;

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
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(home(page)).toBeVisible();
  await page.waitForTimeout(PAST_TOKEN_LIFE_MS);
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
  await Promise.all([page.goto("/"), other.goto("/")]);
  await page.waitForTimeout(PAST_TOKEN_LIFE_MS);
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
