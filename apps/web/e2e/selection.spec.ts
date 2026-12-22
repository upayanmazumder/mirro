import { expect, type Page } from "@playwright/test";
import { canvas, objectRows, openBoard, person, test } from "./support";

/**
 * The two notes span 520 by 360 board units. Fit the board keeps zoom 1 for them in the default viewport,
 * so a note's middle on screen follows from the canvas size alone.
 */
async function fitted(page: Page) {
  await page.getByRole("button", { name: "Fit the board" }).click();
  const box = await canvas(page).boundingBox();
  if (box === null) throw new Error("The canvas has no box.");
  return {
    empty: { x: 24, y: box.height / 2 },
    right: { x: 160 + box.width / 2, y: 80 + box.height / 2 },
    page: (point: { x: number; y: number }) => ({
      x: box.x + point.x,
      y: box.y + point.y,
    }),
  };
}

test("aligning stickies from the toolbar and locking one from the menu", async ({
  browser,
}) => {
  const owner = await person(browser, "Owner");
  const { page, api } = owner;
  // The camera jumps instead of gliding, so the note positions are known right after Fit the board.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const boardId = await api.board(await api.workspace());
  const left = await api.sticky(boardId, 0, 0, "Left");
  const right = await api.sticky(boardId, 320, 160, "Right");
  await openBoard(page, boardId);
  await expect(objectRows(page, "Sticky note")).toHaveCount(2);
  const view = await fitted(page);
  const positions = async () => {
    const objects = await api.objects(boardId);
    const at = (id: string) => objects.find((object) => object.id === id);
    return [at(left.id), at(right.id)].map((object) => ({
      x: object?.x,
      y: object?.y,
    }));
  };

  await canvas(page).click({ button: "right", position: view.empty });
  await page.getByRole("menuitem", { name: "Select all" }).click();
  const toolbar = page.getByRole("toolbar", { name: "Selection tools" });
  await toolbar.getByRole("button", { name: "Align" }).click();
  await page.getByRole("menuitem", { name: "Align top" }).click();
  await expect.poll(positions).toEqual([
    { x: 0, y: 0 },
    { x: 320, y: 0 },
  ]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(positions).toEqual([
    { x: 0, y: 0 },
    { x: 320, y: 160 },
  ]);

  const drag = async () => {
    const from = view.page(view.right);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 120, from.y, { steps: 6 });
    await page.mouse.up();
  };
  // A right click inside a selection keeps it, so a click on empty space first leaves only the right note.
  await canvas(page).click({ position: view.empty });
  await canvas(page).click({ button: "right", position: view.right });
  await page.getByRole("menuitem", { name: "Lock" }).click();
  await expect(toolbar.getByRole("button", { name: "Unlock" })).toBeVisible();
  await drag();
  await canvas(page).click({ button: "right", position: view.right });
  await page.getByRole("menuitem", { name: "Unlock" }).click();
  await drag();
  // Only the drag after Unlock moved the note, so it went 120 units and not 240.
  await expect.poll(positions).toEqual([
    { x: 0, y: 0 },
    { x: 440, y: 160 },
  ]);
});
