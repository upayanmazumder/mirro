import { expect } from "@playwright/test";
import { person, test } from "./support";

test("a page that cannot reach the server says so, and loads by itself when the server is back", async ({
  browser,
}) => {
  // A service worker would answer the page without the network, so the test keeps it out.
  const { page, context } = await person(browser, "Una", {
    serviceWorkers: "block",
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /^Good to see you/ }),
  ).toBeVisible();

  let down = true;
  await context.route("**/api/**", (route) =>
    down ? route.abort("connectionrefused") : route.continue(),
  );
  await page.reload();
  const message = page.getByRole("heading", {
    name: "Mirro can't reach the server",
  });
  // The page retries a few times before it gives up on the first answer, so this takes a few seconds.
  await expect(message).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByText("Check your connection. Mirro keeps trying."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page).toHaveTitle("Server not reachable · Mirro");

  down = false;
  await expect(
    page.getByRole("heading", { name: /^Good to see you/ }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(message).toHaveCount(0);
});
