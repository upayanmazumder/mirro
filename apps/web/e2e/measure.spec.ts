import { appendFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { canvas, openBoard, person, test } from "./support";

const N = Number(process.env.MEASURE_N ?? 1000);
const OUT = process.env.MEASURE_OUT ?? "/tmp/fix137/results.jsonl";
const SHOTS = process.env.MEASURE_SHOTS ?? "/tmp/fix137/shots";
const LABEL = process.env.MEASURE_LABEL ?? "after";
const log = (name: string, data: unknown) =>
  appendFileSync(OUT, JSON.stringify({ label: LABEL, name, data }) + "\n");

const VITALS = `
  window.__v = { cls: 0, long: [] };
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__v.cls += e.value }).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) window.__v.long.push(Math.round(e.duration)) }).observe({ type: "longtask", buffered: true });
`;
const vitals = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __v: { cls: number; long: number[] } }).__v,
  );

async function frames(page: Page, action: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as { __f: number[]; __run: boolean };
    w.__f = [];
    w.__run = true;
    let last = performance.now();
    const tick = (now: number) => {
      w.__f.push(now - last);
      last = now;
      if (w.__run) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await action();
  await page.waitForTimeout(600);
  return page.evaluate(() => {
    const w = window as unknown as { __f: number[]; __run: boolean };
    w.__run = false;
    const s = [...w.__f].sort((a, b) => a - b);
    return { n: s.length, p95: s[Math.floor(s.length * 0.95)], max: s.at(-1) };
  });
}

test.describe.configure({ mode: "serial" });

test("landing CLS", async ({ browser }) => {
  for (const [w, h] of [
    [1440, 900],
    [375, 740],
  ] as const) {
    const results: number[] = [];
    for (let run = 0; run < 3; run++) {
      const context = await browser.newContext({
        viewport: { width: w, height: h },
      });
      await context.addInitScript(VITALS);
      const page = await context.newPage();
      await page.goto("/welcome");
      await page.waitForTimeout(2500);
      results.push(Number((await vitals(page)).cls.toFixed(4)));
      await context.close();
    }
    log(`landing CLS ${w}`, results);
  }
});

test("offline status delay", async ({ browser }) => {
  const a = await person(browser, "Offline");
  const boardId = await a.api.board(await a.api.workspace());
  await openBoard(a.page, boardId);
  await a.page.getByRole("status").filter({ hasText: "Saved" }).waitFor();
  const t = Date.now();
  await a.context.setOffline(true);
  const seen = await a.page
    .getByRole("status")
    .filter({ hasText: "offline" })
    .waitFor({ timeout: 5000 })
    .then(
      () => Date.now() - t,
      () => "not within 5000 ms",
    );
  log("offline status ms", seen);
  await a.context.setOffline(false);
});

test("1000-object board", async ({ browser }) => {
  test.setTimeout(1_200_000);
  const owner = await person(browser, "Perf");
  const boardId = await owner.api.board(await owner.api.workspace());
  for (let s = 0; s < N; s += 25)
    await Promise.all(
      Array.from({ length: 25 }, (_, o) =>
        owner.api.sticky(
          boardId,
          ((s + o) % 40) * 220,
          Math.floor((s + o) / 40) * 220,
          `Note ${s + o}`,
        ),
      ),
    );
  // First open: no stored camera.
  const first = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: await owner.context.storageState(),
  });
  await first.addInitScript(VITALS);
  const page = await first.newPage();
  page.on("pageerror", (e) => log("pageerror", String(e.stack ?? e)));
  page.on("console", (m) => {
    if (m.type() === "error") log("console", m.text().slice(0, 600));
  });
  await openBoard(page, boardId);
  await page.waitForTimeout(1500);
  const v = await vitals(page);
  log("1000 first open long tasks", {
    max: Math.max(0, ...v.long),
    all: v.long,
  });
  await page.screenshot({ path: `${SHOTS}/${LABEL}-1000-first-open.png` });
  const fbox = (await canvas(page).boundingBox())!;
  const pan = await frames(page, async () => {
    await canvas(page).focus();
    await page.keyboard.press("h");
    await page.mouse.move(fbox.x + 600, fbox.y + 400);
    await page.mouse.down();
    const started = Date.now();
    let step = 0;
    while (Date.now() - started < 3000) {
      step += 1;
      await page.mouse.move(
        fbox.x + 600 + Math.sin(step / 10) * 300,
        fbox.y + 400 + Math.cos(step / 10) * 200,
      );
    }
    await page.mouse.up();
  });
  log("1000 first-open fitted pan frames", pan);
  await first.close();

  // A returning visit at 100%, then 15 zoom-out steps across the bitmap buckets.
  const again = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: await owner.context.storageState(),
  });
  await again.addInitScript(
    ([id]) =>
      localStorage.setItem(
        `mirro.camera.${id}`,
        JSON.stringify({ x: 0, y: 0, zoom: 1 }),
      ),
    [boardId],
  );
  await again.addInitScript(VITALS);
  const p2 = await again.newPage();
  await openBoard(p2, boardId);
  await p2.waitForTimeout(1500);
  const v2 = await vitals(p2);
  log("1000 stored camera long tasks", {
    max: Math.max(0, ...v2.long),
    all: v2.long,
  });
  const box = (await canvas(p2).boundingBox())!;
  await p2.mouse.move(box.x + 600, box.y + 400);
  const f = await frames(p2, async () => {
    await canvas(p2).focus();
    await p2.keyboard.press("h");
    await p2.mouse.move(box.x + 600, box.y + 400);
    await p2.mouse.down();
    for (let i = 0; i < 80; i++)
      await p2.mouse.move(box.x + 600 - i * 8, box.y + 400 - i * 4);
    await p2.mouse.up();
    for (let i = 0; i < 15; i++) await p2.mouse.wheel(0, 200);
  });
  log("1000 zoom-out frames", f);
  await p2.screenshot({ path: `${SHOTS}/${LABEL}-1000-zoomed-out.png` });
  await again.close();
});

test("retro opens with frames in view", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill("owner@mirro.demo");
  await page.getByLabel("Password").fill("mirro-demo-2026");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page
    .getByRole("link", { name: /Mirro demo/ })
    .first()
    .click();
  await page.waitForTimeout(800);
  await page
    .getByRole("link", { name: /Sprint 42 retro/ })
    .first()
    .click();
  await page.waitForURL(/\/b\//);
  const boardId = new URL(page.url()).pathname.split("/").pop()!;
  await openBoard(page, boardId);
  await page.waitForTimeout(1000);
  const camera = await page.evaluate(
    (id) =>
      JSON.parse(
        localStorage.getItem(`mirro.camera.${id}`) ?? '{"x":0,"y":0,"zoom":1}',
      ),
    boardId,
  );
  const box = (await canvas(page).boundingBox())!;
  const token = await page.evaluate(
    async () =>
      (await (await fetch("/api/auth/refresh", { method: "POST" })).json())
        .access_token,
  );
  const listed = await (
    await context.request.get(`/api/boards/${boardId}/objects`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json();
  const frames = (
    listed.objects as {
      type: string;
      x: number;
      y: number;
      w: number;
      h: number;
      text: string;
    }[]
  ).filter((o) => o.type === "frame");
  const inView = frames.map((o) => {
    const left = (o.x - camera.x) * camera.zoom;
    const top = (o.y - camera.y) * camera.zoom;
    return {
      text: o.text,
      inView:
        left >= 0 &&
        top >= 0 &&
        left + o.w * camera.zoom <= box.width &&
        top + o.h * camera.zoom <= box.height,
    };
  });
  log("retro frames in view", { camera, inView });
  await page.screenshot({ path: `${SHOTS}/${LABEL}-retro-open.png` });
  await context.close();
});
