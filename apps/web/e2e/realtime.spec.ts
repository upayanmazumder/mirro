import { expect } from "@playwright/test";
import { expectReplica, snapshot } from "./document";
import {
  addSticky,
  moveRight,
  objectRows,
  openBoard,
  person,
  test,
} from "./support";

const PEOPLE = 6;
const STICKIES = 10;
const MOVES = 5;

test("six people editing at once converge to the API list", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const owner = await person(browser, "Owner");
  const boardId = await owner.api.board(await owner.api.workspace());
  const people = [owner];
  for (let index = 1; index < PEOPLE; index++) {
    const editor = await person(browser, `Editor${index}`);
    await owner.api.share(boardId, editor.api, "editor");
    people.push(editor);
  }
  await Promise.all(people.map(({ page }) => openBoard(page, boardId)));

  await Promise.all(
    people.map(async ({ page }, who) => {
      for (let index = 0; index < STICKIES; index++)
        await addSticky(page, `p${who} n${index}`);
    }),
  );

  const total = PEOPLE * STICKIES;
  await expect
    .poll(async () => (await owner.api.objects(boardId)).length, {
      timeout: 30_000,
    })
    .toBe(total);
  const labels = Array.from({ length: PEOPLE }, (_, who) =>
    Array.from({ length: STICKIES }, (_, index) => `p${who} n${index}`),
  )
    .flat()
    .sort();
  await expect
    .poll(async () =>
      (await owner.api.objects(boardId)).map((object) => object.text).sort(),
    )
    .toEqual(labels);
  const before = snapshot(await owner.api.objects(boardId));
  await Promise.all(
    people.map(async ({ page }, who) => {
      for (let index = 0; index < MOVES; index++)
        await moveRight(page, `Sticky note: p${who} n${index}`);
    }),
  );
  const expected = before.map((object) => ({
    ...object,
    x: object.x + (/ n[0-4]$/.test(object.text) ? 8 : 0),
  }));
  await expect
    .poll(async () => snapshot(await owner.api.objects(boardId)))
    .toEqual(expected);
  for (const { page } of people) {
    await expect(objectRows(page, "Sticky note")).toHaveCount(total);
    await expectReplica(page, boardId, expected);
  }
});
