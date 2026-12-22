import { expect } from "@playwright/test";
import { openBoard, person, test } from "./support";

test("a mention gives the other person one unread notification", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  const mentioned = await person(browser, "Mira");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, mentioned.api, "commenter");
  await mentioned.page.goto("/");
  await expect(
    mentioned.page.getByRole("button", { name: "Notifications", exact: true }),
  ).toBeVisible();

  await openBoard(owner.page, boardId);
  const page = owner.page;
  await page.getByRole("tab", { name: "Comments" }).click();
  // Typing @ and the first letters of a name lists the members. Enter picks the first one.
  const comment = page.getByRole("textbox", { name: "New comment" });
  await comment.pressSequentially("@Mir");
  await expect(page.getByRole("option", { name: "Mira" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(comment).toHaveValue(/^@\[Mira\]\(user:[0-9a-f-]{36}\) $/);
  await comment.pressSequentially("can you check this?");
  await page.getByRole("button", { name: "Add comment" }).click();

  await mentioned.page.reload();
  const bell = mentioned.page.getByRole("button", {
    name: "Notifications, 1 unread",
  });
  await expect(bell).toBeVisible();

  await bell.click();
  const popover = mentioned.page.getByRole("dialog", { name: "Notifications" });
  await popover
    .getByRole("link", { name: `${owner.api.account.name} mentioned you` })
    .click();
  await expect(mentioned.page).toHaveURL(new RegExp(`/b/${boardId}\\?thread=`));
  await expect(
    mentioned.page.getByRole("tab", { name: "Comments" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    mentioned.page.getByRole("button", { name: "Notifications", exact: true }),
  ).toBeVisible();
});
