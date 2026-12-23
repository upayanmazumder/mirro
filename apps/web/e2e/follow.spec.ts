import { expect, type Page } from "@playwright/test";
import { canvas, openBoard, person, test } from "./support";

interface Camera {
  x: number;
  y: number;
  zoom: number;
}

/** The canvas saves its camera 300 ms after each change, so the stored copy shows where the view is. */
async function camera(page: Page, boardId: string): Promise<Camera | null> {
  const value = await page.evaluate(
    (key) => localStorage.getItem(key),
    `mirro.camera.${boardId}`,
  );
  return value === null ? null : (JSON.parse(value) as Camera);
}

/** Scrolls the canvas from its middle, which pans the view. */
async function scroll(page: Page, deltaY: number): Promise<void> {
  const box = await canvas(page).boundingBox();
  if (box === null) throw new Error("The canvas has no box.");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, deltaY);
}

test("a follower's view moves with the leader until the follower scrolls", async ({
  browser,
}) => {
  const leader = await person(browser, "Olive");
  const follower = await person(browser, "Bea");
  const boardId = await leader.api.board(await leader.api.workspace());
  await leader.api.share(boardId, follower.api, "editor");
  // Counts what the follower's socket receives, so the test can tell when the leader's next view arrived.
  let received = 0;
  follower.page.on("websocket", (socket) =>
    socket.on("framereceived", () => (received += 1)),
  );
  await openBoard(leader.page, boardId);
  await openBoard(follower.page, boardId);

  const follow = follower.page.getByRole("button", { name: "Follow Olive" });
  await follow.click();
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  const banner = follower.page.getByRole("status").filter({
    hasText: "Following Olive",
  });
  await expect(banner).toBeVisible();

  // Both pages have the same size, so the follower's camera matches the leader's.
  await scroll(leader.page, 400);
  await expect
    .poll(() => camera(leader.page, boardId))
    .toMatchObject({
      y: 400,
    });
  await expect
    .poll(async () => (await camera(follower.page, boardId))?.y)
    .toBeCloseTo(400, 0);

  await scroll(follower.page, -100);
  await expect(banner).toBeHidden();
  await expect(follow).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(async () => (await camera(follower.page, boardId))?.y)
    .toBeCloseTo(300, 0);
  const stopped = await camera(follower.page, boardId);
  // From here the follower's glide and its 300 ms camera save run on a clock that the test moves.
  await follower.page.clock.install();
  const before = received;
  await scroll(leader.page, 400);
  await expect
    .poll(() => camera(leader.page, boardId))
    .toMatchObject({
      y: 800,
    });
  // The leader's view has reached the follower by now. If it moved the follower, the glide and the save would end within a second.
  await expect.poll(() => received).toBeGreaterThan(before);
  await follower.page.clock.runFor(1_000);
  expect(await camera(follower.page, boardId)).toEqual(stopped);
});
