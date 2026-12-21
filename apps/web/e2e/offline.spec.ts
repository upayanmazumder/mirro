import { expect, test } from "@playwright/test";
import { canvas, moveRight, openBoard, person } from "./support";

test("edits made offline merge with edits made online", async ({
  browser,
  request,
}) => {
  const a = await person(browser, request, "Ana");
  const b = await person(browser, request, "Ben");
  const boardId = await a.api.board(await a.api.workspace());
  await a.api.share(boardId, b.api, "editor");
  for (let index = 0; index < 10; index++)
    await a.api.sticky(boardId, index * 240, 0, `note ${index}`);
  await openBoard(a.page, boardId);
  await openBoard(b.page, boardId);

  await a.context.setOffline(true);
  await expect(
    a.page.getByRole("status").filter({ hasText: "offline" }),
  ).toBeVisible();
  await canvas(a.page).focus();
  for (let index = 0; index < 5; index++)
    await moveRight(a.page, `Sticky note: note ${index}`);
  for (let index = 5; index < 10; index++)
    await moveRight(b.page, `Sticky note: note ${index}`);
  await a.context.setOffline(false);

  // Each move adds 8 to x, so every note ends 8 right of where the API placed it.
  const expected = Array.from({ length: 10 }, (_, index) => index * 240 + 8);
  await expect
    .poll(
      async () =>
        (
          await a.api.get<{ objects: { x: number }[] }>(
            `/api/boards/${boardId}/objects`,
          )
        ).objects
          .map((object) => object.x)
          .sort((left, right) => left - right),
      { timeout: 30_000 },
    )
    .toEqual(expected);
  for (const { page } of [a, b])
    await expect(
      page.getByRole("status").filter({ hasText: "offline" }),
    ).toHaveCount(0);
});
