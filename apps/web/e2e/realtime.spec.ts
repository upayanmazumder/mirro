import { expect, test } from "@playwright/test";
import { addSticky, moveRight, objectRows, openBoard, person } from "./support";

const PEOPLE = 6;
const STICKIES = 10;
const MOVES = 5;

test("six people editing at once converge to the API list", async ({
  browser,
  request,
}) => {
  test.setTimeout(300_000);
  const owner = await person(browser, request, "Owner");
  const boardId = await owner.api.board(await owner.api.workspace());
  const people = [owner];
  for (let index = 1; index < PEOPLE; index++) {
    const editor = await person(browser, request, `Editor${index}`);
    await owner.api.share(boardId, editor.api, "editor");
    people.push(editor);
  }
  await Promise.all(people.map(({ page }) => openBoard(page, boardId)));

  await Promise.all(
    people.map(async ({ page }, who) => {
      for (let index = 0; index < STICKIES; index++)
        await addSticky(page, `p${who} n${index}`);
      for (let index = 0; index < MOVES; index++)
        await moveRight(page, `Sticky note: p${who} n${index}`);
    }),
  );

  const total = PEOPLE * STICKIES;
  await expect
    .poll(async () => (await owner.api.objects(boardId)).length, {
      timeout: 30_000,
    })
    .toBe(total);
  for (const { page } of people)
    await expect(objectRows(page, "Sticky note")).toHaveCount(total, {
      timeout: 30_000,
    });
});
