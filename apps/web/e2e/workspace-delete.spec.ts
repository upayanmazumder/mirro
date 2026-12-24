import { expect, type Page } from "@playwright/test";
import { canvas, person, test } from "./support";

const home = (page: Page) =>
  page.getByRole("heading", { name: /^Good to see you/ });

test("an owner deletes a workspace and its open boards close", async ({
  browser,
}) => {
  const { api, context, page } = await person(browser, "Ora");
  const workspaceId = await api.workspace("Doomed workspace");
  const boardId = await api.board(workspaceId, "Doomed board");

  const open = await context.newPage();
  await open.goto(`/b/${boardId}`);
  await expect(canvas(open)).toBeVisible();

  await page.goto(`/w/${workspaceId}/settings`);
  await page.getByRole("button", { name: "Delete workspace" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete workspace" });
  const confirm = dialog.getByRole("button", { name: "Delete workspace" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Type the workspace name to confirm").fill("Doomed");
  await expect(confirm).toBeDisabled();
  await dialog
    .getByLabel("Type the workspace name to confirm")
    .fill("Doomed workspace");
  await confirm.click();

  await expect(home(page)).toBeVisible();
  await expect(page.getByText("Workspace deleted.")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Doomed workspace/ }),
  ).toHaveCount(0);

  await open.bringToFront();
  await expect(
    open.getByRole("heading", { name: /^We can't find this board/ }),
  ).toBeVisible();

  await page.goto(`/w/${workspaceId}`);
  await expect(
    page.getByRole("heading", { name: /^We can't find this workspace/ }),
  ).toBeVisible();
});

test("an editor does not see the delete section", async ({ browser }) => {
  const owner = await person(browser, "Pia");
  const editor = await person(browser, "Quin");
  const workspaceId = await owner.api.workspace("Kept workspace");
  await owner.api.post(`/api/workspaces/${workspaceId}/members`, {
    email: editor.api.account.email,
    role: "editor",
  });
  await editor.page.goto(`/w/${workspaceId}/settings`);
  await expect(
    editor.page.getByRole("heading", { name: "Members" }),
  ).toBeVisible();
  await expect(
    editor.page.getByRole("button", { name: "Delete workspace" }),
  ).toHaveCount(0);
});
