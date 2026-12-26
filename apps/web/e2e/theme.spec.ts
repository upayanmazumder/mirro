import { expect, type Page } from "@playwright/test";
import { PASSWORD, person, test } from "./support";

const contrast = (page: Page) =>
  page.evaluate(() => document.documentElement.dataset.contrast);

async function toggleContrast(page: Page) {
  await page.getByRole("button", { name: "Account" }).click();
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/me/preferences") &&
      response.request().method() === "PUT" &&
      // The first visit also saves the device look, so this waits for the new choice.
      (response.request().postDataJSON() as { contrast: string }).contrast ===
        "more" &&
      response.ok(),
  );
  await page.getByRole("menuitemcheckbox", { name: "High contrast" }).click();
  await saved;
  await page.keyboard.press("Escape");
}

test("high contrast follows the person across tabs, sign-out, and devices", async ({
  browser,
}) => {
  const { api, context, page } = await person(browser, "Hana");
  await page.goto("/");
  const other = await context.newPage();
  await other.goto("/");
  await toggleContrast(page);
  await expect.poll(() => contrast(other)).toBe("more");

  const phone = await browser.newContext();
  const phonePage = await phone.newPage();
  await phonePage.goto("/login");
  expect(await contrast(phonePage)).toBe("normal");
  await phonePage.getByLabel("Email").fill(api.account.email);
  await phonePage.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await phonePage.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect.poll(() => contrast(phonePage)).toBe("more");

  await phonePage.getByRole("button", { name: "Account" }).click();
  await phonePage.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(phonePage).toHaveURL(/\/login/);
  expect(await contrast(phonePage)).toBe("more");
  await phone.close();
});

test("high contrast chosen while signed out stays on at the first sign-in", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/signup");
  // The signed-out pages have no contrast control, so the choice goes where the store keeps it.
  await page.evaluate(() => localStorage.setItem("mirro.contrast", "more"));
  await page.reload();
  expect(await contrast(page)).toBe("more");
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/me/preferences") &&
      response.request().method() === "PUT" &&
      response.ok(),
  );
  await page.getByLabel("Name").fill("Ines");
  await page.getByLabel("Email").fill(`ines-${Date.now()}@e2e.mirro.test`);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  const body = (await (await saved).json()) as { contrast: string };
  expect(body.contrast).toBe("more");
  expect(await contrast(page)).toBe("more");
  await context.close();
});
