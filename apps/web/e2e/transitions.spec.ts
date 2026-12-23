import { expect, type Browser, type Page } from "@playwright/test";
import { StateRecorder } from "./states";
import { canvas, PASSWORD, person, test, type Account } from "./support";

/**
 * Each flow records every state its pages render. A flow that ends on a real page must never show
 * the not-found or the error page on the way, not even for one frame.
 */

const home = (page: Page) =>
  page.getByRole("heading", { name: /^Good to see you/ });
const signIn = (page: Page) =>
  page.getByRole("heading", { name: "Welcome back" });

async function signOutFromHome(page: Page) {
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}

async function signOutFromBoard(page: Page) {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}

async function fillSignIn(page: Page, account: Account) {
  await expect(signIn(page)).toBeVisible();
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** A browser context without a session, with its recorder. */
async function signedOut(browser: Browser) {
  const context = await browser.newContext();
  const recorder = await StateRecorder.start(context);
  return { context, recorder, page: await context.newPage() };
}

test("a signed-out deep link to a board signs in and opens the board", async ({
  browser,
}) => {
  const owner = await person(browser, "Ada");
  const boardId = await owner.api.board(await owner.api.workspace());
  const { recorder, page } = await signedOut(browser);

  await page.goto(`/b/${boardId}`);
  await expect(page).toHaveURL(/\/login\?next=/);
  await fillSignIn(page, owner.api.account);
  await expect(page).toHaveURL(new RegExp(`/b/${boardId}$`));
  await expect(canvas(page)).toBeVisible();
  recorder.expectNoErrorScreen();
});

test("signing out from the home page and from a board opens the sign-in page", async ({
  browser,
}) => {
  const fromHome = await person(browser, "Bea");
  const homeRecorder = await StateRecorder.start(fromHome.context);
  await fromHome.page.goto("/");
  await expect(home(fromHome.page)).toBeVisible();
  await signOutFromHome(fromHome.page);
  await expect(signIn(fromHome.page)).toBeVisible();
  homeRecorder.expectNoErrorScreen();

  const fromBoard = await person(browser, "Cy");
  const boardId = await fromBoard.api.board(await fromBoard.api.workspace());
  const boardRecorder = await StateRecorder.start(fromBoard.context);
  await fromBoard.page.goto(`/b/${boardId}`);
  await expect(canvas(fromBoard.page)).toBeVisible();
  await signOutFromBoard(fromBoard.page);
  await expect(signIn(fromBoard.page)).toBeVisible();
  boardRecorder.expectNoErrorScreen();
});

test("signing out in a second tab moves the first tab from home to sign-in", async ({
  browser,
}) => {
  const { context, page } = await person(browser, "Dev");
  const recorder = await StateRecorder.start(context);
  const other = await context.newPage();
  await Promise.all([page.goto("/"), other.goto("/")]);
  await expect(home(page)).toBeVisible();
  await expect(home(other)).toBeVisible();
  await signOutFromHome(other);
  await expect(signIn(other)).toBeVisible();
  await expect(signIn(page)).toBeVisible();
  recorder.expectNoErrorScreen();
});

test("the welcome and sign-in pages send a signed-in person home", async ({
  browser,
}) => {
  const { context, page } = await person(browser, "Eve");
  const recorder = await StateRecorder.start(context);
  await page.goto("/welcome");
  await expect(home(page)).toBeVisible();
  await page.goto("/login");
  await expect(home(page)).toBeVisible();
  recorder.expectNoErrorScreen();
});

test("creating a workspace and a board from their dialogs opens them", async ({
  browser,
}) => {
  const { context, page } = await person(browser, "Fay");
  const recorder = await StateRecorder.start(context);
  await page.goto("/");
  await expect(home(page)).toBeVisible();
  await page.getByRole("button", { name: "New workspace" }).first().click();
  await page.getByLabel("Workspace name").fill("Hop workspace");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(
    page.getByRole("heading", { name: "Hop workspace", level: 1 }),
  ).toBeVisible();

  await page.getByRole("button", { name: "New board" }).first().click();
  await page.getByLabel("Board name").fill("Hop board");
  await page.getByRole("button", { name: "Create board" }).click();
  await expect(page).toHaveURL(/\/b\//);
  await expect(canvas(page)).toBeVisible();
  recorder.expectNoErrorScreen();
});

test("a board deleted in another tab ends on the board not-found page", async ({
  browser,
}) => {
  const { api, context, page } = await person(browser, "Gil");
  const workspaceId = await api.workspace();
  const boardId = await api.board(workspaceId, "Doomed board");
  const recorder = await StateRecorder.start(context);
  await page.goto(`/b/${boardId}`);
  await expect(canvas(page)).toBeVisible();

  const list = await context.newPage();
  await list.goto(`/w/${workspaceId}`);
  await list.getByRole("button", { name: "Options for Doomed board" }).click();
  await list.getByRole("menuitem", { name: "Delete board" }).click();
  await expect(list.getByText("Board deleted")).toBeVisible();

  await page.bringToFront();
  const notFound = /^We can't find this board/;
  await expect(page.getByRole("heading", { name: notFound })).toBeVisible();
  recorder.expectNoErrorScreenBefore(page, notFound);
});

test("leaving a workspace from its settings ends on the home page", async ({
  browser,
}) => {
  const owner = await person(browser, "Hal");
  const leaver = await person(browser, "Ida");
  const workspaceId = await owner.api.workspace("Shared workspace");
  // A second owner can remove themselves, because the workspace keeps an owner.
  await owner.api.post(`/api/workspaces/${workspaceId}/members`, {
    email: leaver.api.account.email,
    role: "owner",
  });
  const recorder = await StateRecorder.start(leaver.context);
  await leaver.page.goto(`/w/${workspaceId}/settings`);
  await leaver.page
    .getByRole("button", { name: `Remove ${leaver.api.account.name}` })
    .click();
  await expect(home(leaver.page)).toBeVisible();
  await expect(
    leaver.page.getByRole("link", { name: /Shared workspace/ }),
  ).toHaveCount(0);
  recorder.expectNoErrorScreen();
});

test("a share link opened signed out signs in and opens the board", async ({
  browser,
}) => {
  const owner = await person(browser, "Jo");
  const guest = await person(browser, "Kim");
  const boardId = await owner.api.board(await owner.api.workspace());
  const link = await owner.api.post<{ token: string }>(
    `/api/boards/${boardId}/share-links`,
    { role: "editor" },
  );
  const { recorder, page } = await signedOut(browser);

  await page.goto(`/s/${link.token}`);
  await expect(page).toHaveURL(/\/login\?next=/);
  await fillSignIn(page, guest.api.account);
  await expect(page).toHaveURL(new RegExp(`/b/${boardId}$`));
  await expect(canvas(page)).toBeVisible();
  recorder.expectNoErrorScreen();
});

test("a stale code file reloads the page once and opens it", async ({
  browser,
}) => {
  // The service worker would answer from its cache, so the route below would not see the request.
  const { api, context, page } = await person(browser, "Lee", {
    serviceWorkers: "block",
  });
  const workspaceId = await api.workspace("Fresh code");
  const recorder = await StateRecorder.start(context);
  // After a deploy the old file is gone, and the host answers its address with index.html.
  let stale = 0;
  await page.route(
    /\/assets\/_auth\.w\._workspaceId-[^/]+\.js$/,
    (route) => {
      stale += 1;
      return route.fulfill({
        status: 404,
        contentType: "text/html",
        body: "<!doctype html><title>Mirro</title>",
      });
    },
    { times: 1 },
  );
  await page.goto(`/w/${workspaceId}`);
  await expect(
    page.getByRole("heading", { name: "Fresh code", level: 1 }),
  ).toBeVisible();
  expect(stale).toBe(1);
  recorder.expectNoErrorScreen();
});

for (const colorScheme of ["light", "dark"] as const)
  test(`a slow page change shows the full-page Mo transition in ${colorScheme}`, async ({
    browser,
  }, info) => {
    // Reduced motion holds Mo still in the middle, so the picture shows the pose.
    const { api, page } = await person(browser, "Mo", {
      colorScheme,
      reducedMotion: "reduce",
    });
    const workspaceId = await api.workspace();
    const boardId = await api.board(workspaceId, "Slow board");
    await page.goto(`/w/${workspaceId}`);
    await page.route(`**/api/boards/${boardId}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      await route.continue();
    });
    await page.getByRole("link", { name: "Slow board" }).click();
    const transition = page.locator(".mo-transition");
    await expect(transition.getByRole("status")).toHaveText("Loading");
    await info.attach(`transition-${colorScheme}.png`, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await expect(canvas(page)).toBeVisible();
    await expect(transition).toHaveCount(0);
  });
