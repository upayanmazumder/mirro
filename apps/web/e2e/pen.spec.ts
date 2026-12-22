import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { canvas, objectRows, openBoard, person, test } from "./support";

test("a drawing shows for a second person and exports to SVG", async ({
  browser,
}) => {
  const owner = await person(browser, "Olive");
  const guest = await person(browser, "Bea");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.share(boardId, guest.api, "viewer");
  await openBoard(owner.page, boardId);
  await openBoard(guest.page, boardId);

  await canvas(owner.page).focus();
  await owner.page.keyboard.press("p");
  await expect(owner.page.getByRole("radio", { name: "Pen" })).toBeChecked();
  const box = await canvas(owner.page).boundingBox();
  if (box === null) throw new Error("The canvas has no box.");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await owner.page.mouse.move(cx + 100, cy);
  await owner.page.mouse.down();
  for (let step = 1; step <= 36; step++) {
    const angle = (step / 36) * Math.PI * 2;
    await owner.page.mouse.move(
      cx + Math.cos(angle) * 100,
      cy + Math.sin(angle) * 100,
    );
  }
  await owner.page.mouse.up();

  await owner.page.getByRole("tab", { name: "Objects" }).click();
  await expect(objectRows(owner.page, "Drawing")).toHaveCount(1);
  await guest.page.getByRole("tab", { name: "Objects" }).click();
  await expect(objectRows(guest.page, "Drawing")).toHaveCount(1);
  await expect
    .poll(async () => (await owner.api.objects(boardId)).map((o) => o.type))
    .toEqual(["path"]);

  const download = owner.page.waitForEvent("download");
  await owner.page.getByRole("button", { name: "Export the board" }).click();
  await owner.page.getByRole("menuitem", { name: "SVG image" }).click();
  const path = await (await download).path();
  expect(await readFile(path, "utf8")).toContain("<path");
});
