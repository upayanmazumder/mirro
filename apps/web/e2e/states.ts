import { expect, type BrowserContext, type Page } from "@playwright/test";

/** One state the page showed: where it was, its main heading, and its status and alert text. */
export interface Frame {
  /** Milliseconds since the Unix epoch, so frames from several pages and reloads line up. */
  at: number;
  path: string;
  h1: string;
  status: string;
}

/** The headings of the not-found page and the error page. */
export const ERROR_SCREEN = /^(We can't find this|This page did not load)/;

declare global {
  interface Window {
    __mirroState?: (frame: Frame) => void;
  }
}

/**
 * Records every state that each page of the context renders, from the first paint on.
 * A MutationObserver runs before the page scripts in every document, reloads included,
 * and reports a frame each time the path, the main heading, or the status text changes.
 * Each tab also keeps its frames in session storage, so a reload cannot drop the last ones.
 */
export class StateRecorder {
  private readonly byPage = new Map<Page, Frame[]>();

  private constructor() {}

  static async start(context: BrowserContext): Promise<StateRecorder> {
    const recorder = new StateRecorder();
    await context.exposeBinding(
      "__mirroState",
      ({ page }: { page: Page }, frame: Frame) => {
        const frames = recorder.byPage.get(page) ?? [];
        // A document sends the frames of the one before it again, so frames sent just before a reload are not lost.
        const key = JSON.stringify(frame);
        if (frames.some((known) => JSON.stringify(known) === key)) return;
        frames.push(frame);
        frames.sort((a, b) => a.at - b.at);
        recorder.byPage.set(page, frames);
      },
    );
    await context.addInitScript(() => {
      const clean = (text: string | null | undefined) =>
        (text ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
      const STORE = "mirro.e2e.frames";
      let kept: unknown[] = [];
      try {
        kept = JSON.parse(sessionStorage.getItem(STORE) ?? "[]") as unknown[];
      } catch {
        kept = [];
      }
      for (const frame of kept) window.__mirroState?.(frame as never);
      let last = "";
      const report = () => {
        const frame = {
          at: Math.round(performance.timeOrigin + performance.now()),
          path: location.pathname,
          h1: clean(document.querySelector("h1")?.textContent),
          status: [
            ...document.querySelectorAll('[role="status"], [role="alert"]'),
          ]
            .map((node) => clean(node.textContent))
            .filter((text) => text !== "")
            .join(" | "),
        };
        const key = `${frame.path}\n${frame.h1}\n${frame.status}`;
        if (key === last) return;
        last = key;
        kept.push(frame);
        try {
          sessionStorage.setItem(STORE, JSON.stringify(kept));
        } catch {
          // Without storage the binding still gets the frame.
        }
        window.__mirroState?.(frame);
      };
      new MutationObserver(report).observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      report();
    });
    return recorder;
  }

  /** The frames of one page, in order. */
  frames(page: Page): Frame[] {
    return this.byPage.get(page) ?? [];
  }

  /** The frames of every page, oldest first. */
  all(): Frame[] {
    return [...this.byPage.values()].flat().sort((a, b) => a.at - b.at);
  }

  /** Fails when any page showed the not-found or the error page. The message lists the frames. */
  expectNoErrorScreen(): void {
    const frames = this.all();
    const bad = frames.filter((frame) => ERROR_SCREEN.test(frame.h1));
    expect(bad, describe(frames)).toEqual([]);
  }

  /**
   * For a flow that ends on a real not-found page in `page`: fails when that page showed an error
   * or not-found screen before the frames of its final heading, or when another page showed one.
   */
  expectNoErrorScreenBefore(page: Page, final: RegExp): void {
    const frames = this.frames(page);
    let tail = frames.length;
    while (tail > 0 && final.test(frames[tail - 1]?.h1 ?? "")) tail -= 1;
    const others = [...this.byPage]
      .filter(([other]) => other !== page)
      .flatMap(([, list]) => list);
    const bad = [...frames.slice(0, tail), ...others].filter((frame) =>
      ERROR_SCREEN.test(frame.h1),
    );
    expect(bad, describe(this.all())).toEqual([]);
  }
}

function describe(frames: Frame[]): string {
  const start = frames[0]?.at ?? 0;
  return frames
    .map(
      (frame) =>
        `+${frame.at - start}ms ${frame.path} h1="${frame.h1}" status="${frame.status}"`,
    )
    .join("\n");
}
