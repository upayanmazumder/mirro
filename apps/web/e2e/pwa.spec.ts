import { devices, expect, type Page } from "@playwright/test";
import { person, test } from "./support";

const IPHONE = devices["iPhone 15"].userAgent;

/** The app listens for install events from its first module, before React replaces the static shell. */
async function appReady(page: Page): Promise<void> {
  await expect(page.locator(".app-shell")).toHaveCount(0);
}

/**
 * Chromium fires beforeinstallprompt only after its own engagement checks, so the test fires one.
 * `prompt` records the call, so the test can see that Install opened the browser's dialog.
 */
async function offerInstall(page: Page): Promise<void> {
  await page.evaluate(() => {
    const event = Object.assign(
      new Event("beforeinstallprompt", { cancelable: true }),
      {
        prompt: () => {
          document.documentElement.dataset.installPrompted = "true";
          return Promise.resolve();
        },
        userChoice: Promise.resolve({ outcome: "accepted" }),
      },
    );
    window.dispatchEvent(event);
  });
}

/** Waits until the page has rendered everything that the last event queued. */
async function rendered(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => setTimeout(resolve)),
        ),
      ),
  );
}

async function workerReady(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

test("the manifest makes Mirro installable", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  const manifest = (await response.json()) as {
    name: string;
    display: string;
    start_url: string;
    icons: { sizes: string; purpose?: string }[];
  };
  expect(manifest).toMatchObject({
    name: "Mirro",
    display: "standalone",
    start_url: "/",
  });
  const sizes = manifest.icons.map((icon) => icon.sizes);
  expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
});

test("the service worker serves the app shell offline and caches no API data", async ({
  browser,
}) => {
  const { context, page } = await person(browser, "Pia");
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Account" }).first(),
  ).toBeVisible();
  await workerReady(page);
  const script = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).active?.scriptURL,
  );
  expect(script).toMatch(/\/sw\.js$/);

  // The signed-in page reloads under the worker, so its API requests pass through the fetch handler.
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Account" }).first(),
  ).toBeVisible();
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) urls.push(request.url);
    }
    return urls;
  });
  expect(cached.length).toBeGreaterThan(0);
  expect(
    cached.filter((url) => new URL(url).pathname.startsWith("/api/")),
  ).toEqual([]);

  await context.setOffline(true);
  await page.goto("/login");
  await expect(page).toHaveTitle("Mirro");
  await appReady(page);
  await context.setOffline(false);
});

test("the install toast shows on signed-in pages, opens the browser dialog and stays away after it closes", async ({
  browser,
}) => {
  // The test fires its own install event, so a real one from Chromium cannot take its place.
  const visitor = await browser.newContext({ serviceWorkers: "block" });
  const signedOut = await visitor.newPage();
  await signedOut.goto("/login");
  await appReady(signedOut);
  await offerInstall(signedOut);
  // Signed-out pages offer no install toast.
  await rendered(signedOut);
  await expect(signedOut.getByText("Install Mirro")).toHaveCount(0);

  const { page } = await person(browser, "Uma", { serviceWorkers: "block" });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Account" }).first(),
  ).toBeVisible();
  await offerInstall(page);
  await page.getByRole("button", { name: "Install", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-install-prompted",
    "true",
  );
  await expect(page.getByText("Install Mirro")).toHaveCount(0);

  await page.reload();
  await expect(
    page.getByRole("button", { name: "Account" }).first(),
  ).toBeVisible();
  await offerInstall(page);
  // The quiet period keeps the toast away, so only the menu entries offer the install.
  await rendered(page);
  await expect(page.getByText("Install Mirro")).toHaveCount(0);
});

test("the account menu and the command palette offer Install Mirro", async ({
  browser,
}) => {
  const { page } = await person(browser, "Ida", { serviceWorkers: "block" });
  await page.goto("/");
  const account = page.getByRole("button", { name: "Account" }).first();
  await expect(account).toBeVisible();
  await offerInstall(page);
  await page.getByRole("button", { name: "Close the message" }).click();

  await account.click();
  await expect(
    page.getByRole("menuitem", { name: "Install Mirro" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("searchbox").fill("install");
  await page.getByRole("menuitem", { name: "Install Mirro" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-install-prompted",
    "true",
  );
});

test("iPhone and iPad get the Share menu steps on signed-in pages", async ({
  browser,
}) => {
  const iphone = { userAgent: IPHONE, serviceWorkers: "block" } as const;
  const visitor = await (await browser.newContext(iphone)).newPage();
  await visitor.goto("/welcome");
  await appReady(visitor);
  await rendered(visitor);
  await expect(
    visitor.getByText("Tap Share, then Add to Home Screen."),
  ).toHaveCount(0);

  const { page } = await person(browser, "Ivy", iphone);
  await page.goto("/");
  await expect(
    page.getByText("Tap Share, then Add to Home Screen."),
  ).toBeVisible();
});
