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
