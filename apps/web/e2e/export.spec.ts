import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { openBoard, person, test } from "./support";

test("a PDF export holds the text of the board", async ({ browser }) => {
  const owner = await person(browser, "Olive");
  const boardId = await owner.api.board(await owner.api.workspace());
  await owner.api.sticky(boardId, 0, 0, "Ship the PDF fix");
  await openBoard(owner.page, boardId);

  const download = owner.page.waitForEvent("download");
  await owner.page.getByRole("button", { name: "Export the board" }).click();
  await owner.page.getByRole("menuitem", { name: "PDF document" }).click();
  const path = await (await download).path();
  // jsPDF writes uncompressed streams, so the drawn note text appears as a literal string.
  expect(await readFile(path, "latin1")).toContain("(Ship the PDF fix) Tj");
});
