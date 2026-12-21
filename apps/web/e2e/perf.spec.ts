import { expect, test } from "@playwright/test";
import { BOARD_READY, canvas, person } from "./support";

const OBJECTS = 2_000;
const COLUMNS = 50;
const SEED_BATCH = 25;
const PAN_MS = 3_000;

test("a 2,000-object board is ready in 2 s and pans at 20 ms frames", async ({
  browser,
  request,
}) => {
  test.setTimeout(300_000);
  const owner = await person(browser, request, "Owner");
  const boardId = await owner.api.board(await owner.api.workspace());
  for (let start = 0; start < OBJECTS; start += SEED_BATCH)
    await Promise.all(
      Array.from({ length: SEED_BATCH }, (_, offset) => {
        const index = start + offset;
        return owner.api.sticky(
          boardId,
          (index % COLUMNS) * 220,
          Math.floor(index / COLUMNS) * 220,
          `Note ${index}`,
        );
      }),
    );
  await expect
    .poll(async () => (await owner.api.objects(boardId)).length)
    .toBe(OBJECTS);

  // A new page in a context that never opened the board has a cold HTTP cache and no IndexedDB copy.
  const page = await owner.context.newPage();
  await page.goto(`/b/${boardId}`);
  const ready = await page.waitForFunction(
    (mark) => performance.getEntriesByName(mark)[0]?.startTime,
    BOARD_READY,
  );
  const readyMs = Number(await ready.jsonValue());
  test
    .info()
    .annotations.push({ type: "board-ready ms", description: String(readyMs) });
  expect(readyMs).toBeLessThan(2_000);

  await canvas(page).focus();
  await page.keyboard.press("h");
  const box = await canvas(page).boundingBox();
  if (box === null) throw new Error("The canvas has no box.");
  await page.evaluate(() => {
    const frames: number[] = [];
    let last = performance.now();
    const tick = (now: number) => {
      frames.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    Object.assign(window, { __frames: frames });
  });
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const started = Date.now();
  let step = 0;
  while (Date.now() - started < PAN_MS) {
    step += 1;
    await page.mouse.move(
      x + Math.sin(step / 10) * 300,
      y + Math.cos(step / 10) * 200,
    );
  }
  await page.mouse.up();
  const frames = await page.evaluate(() =>
    (window as unknown as { __frames: number[] }).__frames.slice(1),
  );
  const sorted = [...frames].sort((left, right) => left - right);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? Infinity;
  test
    .info()
    .annotations.push({ type: "pan p95 ms", description: p95.toFixed(1) });
  expect(p95).toBeLessThan(20);
});
