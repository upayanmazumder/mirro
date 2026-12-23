import type { BrowserContext, Page } from "@playwright/test";

/** An element that came and went again within this long counts as a flash. */
const FLASH_MS = 400;

export interface Flash {
  text: string;
  /** How long the element lived. */
  ms: number;
}

interface Watched {
  mounts: string[];
  flashes: Flash[];
  /** When the last element mounted or went, in performance.now() time. */
  changed: number;
}

declare global {
  interface Window {
    __flashes: Watched;
  }
}

/**
 * Records, in every page of the context, the elements that mount and the ones that go again within 400 ms.
 * It starts before the page scripts, so the first paint is covered. Read it with `mounted` and `flashed`.
 */
export async function watchFlashes(context: BrowserContext): Promise<void> {
  await context.addInitScript(
    ([limit]) => {
      const watched: Watched = {
        mounts: [],
        flashes: [],
        changed: performance.now(),
      };
      window.__flashes = watched;
      const born = new WeakMap<Node, number>();
      const textOf = (node: Node) =>
        (node.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
      new MutationObserver((records) => {
        const now = performance.now();
        watched.changed = now;
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1) continue;
            born.set(node, now);
            const text = textOf(node);
            if (text !== "") watched.mounts.push(text);
          }
          for (const node of record.removedNodes) {
            const at = born.get(node);
            if (node.nodeType !== 1 || at === undefined) continue;
            const text = textOf(node);
            if (now - at < Number(limit) && text !== "")
              watched.flashes.push({ text, ms: Math.round(now - at) });
          }
        }
      }).observe(document, { childList: true, subtree: true });
    },
    [FLASH_MS],
  );
}

async function read(page: Page): Promise<Watched> {
  return page.evaluate(() => window.__flashes);
}

/** The text of every element that mounted and matches `pattern`. Nested elements count once each. */
export async function mounted(page: Page, pattern: RegExp): Promise<string[]> {
  return (await read(page)).mounts.filter((text) => pattern.test(text));
}

/** The elements that matched `pattern` and went again within 400 ms of mounting. */
export async function flashed(page: Page, pattern: RegExp): Promise<Flash[]> {
  return (await read(page)).flashes.filter(({ text }) => pattern.test(text));
}

/**
 * Waits until no element has mounted or gone for 400 ms. Any flash that the page has in it
 * is over by then, so a test that finds none can trust it.
 */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(
    (limit) => performance.now() - window.__flashes.changed >= limit,
    FLASH_MS,
  );
}

/** Forgets what the page recorded so far, so a test can start measuring after its setup. */
export async function forgetFlashes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const watched = window.__flashes;
    watched.mounts.length = 0;
    watched.flashes.length = 0;
  });
}
