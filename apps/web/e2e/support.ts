import type { BoardObject } from "../src/api/gen";
import {
  test as base,
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContextOptions,
  type BrowserContext,
  type Page,
} from "@playwright/test";

export const PASSWORD = "e2e-password-1234";
/** Access tokens live for 5 s in the e2e stack, so the API helper refreshes after this time. */
const TOKEN_MS = 3_000;

export interface Account {
  id: string;
  name: string;
  email: string;
}

interface Session {
  access_token: string;
  user: { id: string };
}

let serial = 0;

function email(name: string): string {
  serial += 1;
  return `${name.toLowerCase()}-${Date.now()}-${serial}@e2e.mirro.test`;
}

async function body<T>(
  response: Awaited<ReturnType<APIRequestContext["get"]>>,
): Promise<T> {
  if (!response.ok())
    throw new Error(
      `${response.url()} returned ${response.status()}: ${await response.text()}`,
    );
  return (await response.json()) as T;
}

/**
 * Calls the public API as one account, with the session of that account's browser context.
 * It never signs in, because sign-in allows 10 tries in 10 minutes from one address.
 * It refreshes through the context's cookie jar. A refresh that races the page's own refresh
 * stays valid, because the API accepts a just-rotated cookie for 30 s.
 */
export class Api {
  private issued = Date.now();
  private refreshing: Promise<void> | null = null;

  constructor(
    private readonly request: APIRequestContext,
    readonly account: Account,
    private token: string,
  ) {}

  private async refresh(): Promise<void> {
    const origin = new URL(String(base.info().project.use.baseURL)).origin;
    const session = await body<Session>(
      await this.request.post("/api/auth/refresh", {
        headers: { Origin: origin },
      }),
    );
    this.token = session.access_token;
    this.issued = Date.now();
  }

  private async headers(): Promise<Record<string, string>> {
    if (Date.now() - this.issued > TOKEN_MS) {
      // Parallel calls share one refresh.
      this.refreshing ??= this.refresh().finally(() => {
        this.refreshing = null;
      });
      await this.refreshing;
    }
    return {
      Authorization: `Bearer ${this.token}`,
      "Idempotency-Key": crypto.randomUUID(),
    };
  }

  async get<T>(path: string): Promise<T> {
    return body<T>(
      await this.request.get(path, { headers: await this.headers() }),
    );
  }

  async post<T>(path: string, data?: unknown): Promise<T> {
    return body<T>(
      await this.request.post(path, { data, headers: await this.headers() }),
    );
  }

  async workspace(name = "E2E workspace"): Promise<string> {
    return (await this.post<{ id: string }>("/api/workspaces", { name })).id;
  }

  async board(workspaceId: string, name = "E2E board"): Promise<string> {
    return (
      await this.post<{ id: string }>(`/api/workspaces/${workspaceId}/boards`, {
        name,
      })
    ).id;
  }

  /** Gives `other` the role on the board through a share link. */
  async share(
    boardId: string,
    other: Api,
    role: "editor" | "commenter" | "viewer",
  ): Promise<void> {
    const link = await this.post<{ token: string }>(
      `/api/boards/${boardId}/share-links`,
      { role },
    );
    await other.post(`/api/share-links/${link.token}/accept`);
  }

  async objects(boardId: string): Promise<BoardObject[]> {
    return (
      await this.get<{ objects: BoardObject[] }>(
        `/api/boards/${boardId}/objects`,
      )
    ).objects;
  }

  async sticky(boardId: string, x: number, y: number, text: string) {
    return this.post<{ id: string }>(`/api/boards/${boardId}/objects`, {
      type: "sticky",
      x,
      y,
      w: 200,
      h: 200,
      text,
    });
  }
}

export interface Person {
  api: Api;
  context: BrowserContext;
  page: Page;
}

/** Signs up a new account in its own browser context. The context keeps the refresh cookie. */
export async function person(
  browser: Browser,
  name: string,
  options?: BrowserContextOptions,
): Promise<Person> {
  const context = await browser.newContext(options);
  const account = { name, email: email(name), id: "" };
  const session = await body<Session>(
    await context.request.post("/api/auth/signup", {
      data: { name, email: account.email, password: PASSWORD },
      headers: { "Idempotency-Key": crypto.randomUUID() },
    }),
  );
  account.id = session.user.id;
  const api = new Api(context.request, account, session.access_token);
  return { api, context, page: await context.newPage() };
}

/**
 * The e2e tests import `test` from here. On a failure it prints what each page of the test shows,
 * because the CI log is the only place where the run can be read. Then it closes the contexts
 * that the test opened, so their sockets do not run into later tests.
 */
export const test = base.extend<{ report: undefined }>({
  report: [
    async ({ browser }, use, info) => {
      const before = new Set(browser.contexts());
      await use(undefined);
      const opened = browser
        .contexts()
        .filter((context) => !before.has(context));
      if (info.status !== info.expectedStatus)
        for (const context of opened)
          for (const page of context.pages()) {
            const snapshot = await page
              .locator("body")
              .ariaSnapshot({ timeout: 2_000 })
              .catch(() => "(no snapshot)");
            console.log(`--- ${page.url()}\n${snapshot.slice(0, 6_000)}`);
          }
      await Promise.all(opened.map((context) => context.close()));
    },
    { auto: true },
  ],
});

/** The access token that the page gets from its next sign-in or refresh. Call it before the step that triggers one. */
export function nextAccessToken(page: Page): Promise<string> {
  return page
    .waitForResponse(
      (response) =>
        /^\/api\/auth\/(login|refresh)$/.test(
          new URL(response.url()).pathname,
        ) && response.ok(),
    )
    .then(async (response) => {
      const session = (await response.json()) as Session;
      return session.access_token;
    });
}

/** Waits until the API rejects the access token, so the next request of the page has to refresh it. */
export async function expectTokenExpired(
  page: Page,
  token: string,
): Promise<void> {
  await expect
    .poll(async () => {
      const response = await page.request.get("/api/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      return response.status();
    })
    .toBe(401);
}

export const BOARD_READY = "mirro:board-ready";

/** Opens a board and waits for the first paint after it synced. */
export async function openBoard(page: Page, boardId: string): Promise<void> {
  await page.goto(`/b/${boardId}`);
  await page.waitForFunction(
    (mark) => performance.getEntriesByName(mark).length > 0,
    BOARD_READY,
  );
}

export function canvas(page: Page) {
  return page.getByRole("application", { name: "Canvas" });
}

export function objectRows(page: Page, kind: string) {
  return page
    .getByRole("grid", { name: "Objects" })
    .getByRole("row", { name: new RegExp(`^${kind}`) });
}

/**
 * Adds a sticky note with the keyboard. Escape clears the selection, because Enter edits a selected object.
 * S picks the tool, Enter places the note, and Escape ends the edit.
 */
export async function addSticky(page: Page, text: string): Promise<void> {
  await canvas(page).focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("s");
  await page.keyboard.press("Enter");
  const editor = page.getByRole("textbox", { name: "Object text" });
  await expect(editor).toBeFocused();
  await editor.pressSequentially(text);
  await page.keyboard.press("Escape");
}

/**
 * Scrolls the Objects list one screen at a time and returns the names of the rows whose name starts with `kind`.
 * The list shows only the rows in view, so a plain row count would miss the rest.
 */
export async function listedObjects(
  page: Page,
  kind: string,
): Promise<string[]> {
  const grid = page.getByRole("grid", { name: "Objects" });
  return grid.evaluate(async (element, prefix) => {
    const found = new Set<string>();
    element.scrollTop = 0;
    for (;;) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      for (const row of element.querySelectorAll('[role="row"]'))
        if (row.textContent.startsWith(prefix)) found.add(row.textContent);
      const before = element.scrollTop;
      element.scrollTop += element.clientHeight * 0.8;
      if (element.scrollTop === before) break;
    }
    return [...found];
  }, kind);
}

/** Waits until the Objects list holds exactly `count` objects whose name starts with `kind`. */
export async function expectListed(
  page: Page,
  kind: string,
  count: number,
): Promise<void> {
  await page.getByRole("tab", { name: "Objects" }).click();
  await expect
    .poll(async () => (await listedObjects(page, kind)).length)
    .toBe(count);
}

/** Selects one object in the Objects panel and moves it right with the arrow key. */
export async function moveRight(page: Page, label: string): Promise<void> {
  await page.getByRole("tab", { name: "Objects" }).click();
  const grid = page.getByRole("grid", { name: "Objects" });
  const row = grid.getByRole("row", { name: label, exact: true });
  // The list renders only the rows in view, so it scrolls until the row exists.
  await grid.evaluate((element) => (element.scrollTop = 0));
  for (let screen = 0; screen < 200 && (await row.count()) === 0; screen += 1) {
    // The next frame renders the rows that the scroll brought into view.
    await grid.evaluate((element) => {
      element.scrollTop += element.clientHeight * 0.8;
      return new Promise((resolve) => requestAnimationFrame(resolve));
    });
  }
  await row.click();
  await page.keyboard.press("Enter");
  await expect(canvas(page)).toBeFocused();
  await page.keyboard.press("ArrowRight");
}

export async function stickyCount(page: Page): Promise<number> {
  await page.getByRole("tab", { name: "Objects" }).click();
  return (await listedObjects(page, "Sticky note")).length;
}
