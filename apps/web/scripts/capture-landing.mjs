// Captures the landing screenshots from the seeded demo board and writes AVIF, WebP, and JPG sizes.
// Needs a running `make stack` with MIRRO_SEED_DEMO=true, plus magick and avifenc on the PATH.
// Run it with `pnpm --filter web run capture-landing`. It takes about 75 s.
//   E2E_BASE_URL        the web address, default http://localhost:5173
//   MIRRO_DEMO_PASSWORD the demo password, default mirro-demo-2026
//   --wait <seconds>    how long to keep the board open after the capture, default 65
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { requireTools, run } from "./lib/tools.mjs";

const { values } = parseArgs({ options: { wait: { type: "string" } } });
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:5173";
const password = process.env.MIRRO_DEMO_PASSWORD ?? "mirro-demo-2026";
// Board previews upload once a minute, so a longer stay lets the owner's browser store them.
const keepOpenMs = Number(values.wait ?? 65) * 1000;
const out = resolve(import.meta.dirname, "../public/landing");

requireTools(["magick", "avifenc"]);
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "mirro-landing-"));

async function capture(target) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1600, height: 1000 },
      colorScheme: "light",
    });
    // The welcome page shows the board in the light theme whatever the machine prefers.
    await context.addInitScript(() => {
      localStorage.setItem("mirro.theme", "light");
    });
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Email").fill("owner@mirro.demo");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("link", { name: /Mirro demo/ })
      .first()
      .click();
    await page
      .getByRole("link", { name: /Sprint 42 retro/ })
      .first()
      .click();
    const canvas = page.getByRole("application", { name: "Canvas" });
    await canvas.waitFor();
    const close = page.getByRole("button", { name: /close.*panel/i });
    if (await close.count()) await close.first().click();
    // The board loads over a socket, so give the first paint a moment to finish.
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: target });
    await page.waitForTimeout(keepOpenMs);
  } finally {
    await browser.close();
  }
}

function encode(source, width) {
  const resized = join(work, `${width}.png`);
  run("magick", [source, "-resize", `${width}x`, "-strip", resized]);
  const base = join(out, `board-demo-${width}`);
  run("magick", [resized, "-strip", "-quality", "85", `${base}.jpg`]);
  run("magick", [resized, "-strip", "-quality", "82", `${base}.webp`]);
  run("avifenc", ["--min", "20", "--max", "32", resized, `${base}.avif`]);
}

try {
  const full = join(work, "capture.png");
  await capture(full);
  encode(full, 1600);
  encode(full, 800);
  console.log("Landing screenshots written to apps/web/public/landing.");
} finally {
  rmSync(work, { recursive: true, force: true });
}
