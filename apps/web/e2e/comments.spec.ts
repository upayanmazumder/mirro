import { expect, test } from "@playwright/test";
import { openBoard, person } from "./support";

test("a mention gives the other person one unread notification", async ({
  browser,
  request,
}) => {
  const owner = await person(browser, request, "Owner");
  const mentioned = await person(browser, request, "Mira");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, mentioned.api, "commenter");
  await mentioned.page.goto("/");
  await expect(
    mentioned.page.getByRole("link", { name: "Notifications", exact: true }),
  ).toBeVisible();

  await openBoard(owner.page, boardId);
  const page = owner.page;
  await page.getByRole("tab", { name: "Comments" }).click();
  await page.getByLabel("Mention a board member").fill("Mira");
  await page.getByRole("option", { name: "Mira" }).click();
  await page
    .getByLabel("New comment")
    .pressSequentially(" can you check this?");
  await page.getByRole("button", { name: "Add comment" }).click();

  await mentioned.page.reload();
  await expect(
    mentioned.page.getByRole("link", { name: "Notifications, 1 unread" }),
  ).toBeVisible();
});
