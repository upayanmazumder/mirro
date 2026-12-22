import { expect } from "@playwright/test";
import { person, test } from "./support";

test("a dialog shows at once when the visitor asks for reduced motion", async ({
  browser,
}) => {
  const { page } = await person(browser, "Remy", { reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Edit profile" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit profile" });
  await expect(dialog).toBeVisible();
  const entrances = await page.evaluate(() =>
    document
      .getAnimations()
      .filter(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName.startsWith("mirro-"),
      )
      .map((animation) => (animation as CSSAnimation).animationName),
  );
  expect(entrances).toEqual([]);
  await expect(dialog).toHaveCSS("opacity", "1");
});
