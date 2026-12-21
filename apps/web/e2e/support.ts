import {
  test as base,
  expect,
  request as requests,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

export const PASSWORD = "e2e-password-1234";
/** Access tokens live for 5 s in the e2e stack, so API helpers refresh after this time. */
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
 * Calls the public API as one account. It has its own cookie jar and session, so its token refresh
 * never rotates the cookie of the browser context. It signs in once, because sign-in is rate limited.
 */
export class Api {
  private token = "";
  private issued = 0;

  constructor(
    private readonly request: APIRequestContext,
    readonly account: Account,
  ) {}

  private async headers(): Promise<Record<string, string>> {
    if (Date.now() - this.issued > TOKEN_MS) {
      const session = await body<Session>(
        this.issued === 0
          ? await this.request.post("/api/auth/login", {
              data: { email: this.account.email, password: PASSWORD },
            })
          : await this.request.post("/api/auth/refresh"),
      );
      this.token = session.access_token;
      this.issued = Date.now();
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

  async objects(boardId: string): Promise<{ id: string; type: string }[]> {
    return (
      await this.get<{ objects: { id: string; type: string }[] }>(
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
export async function person(browser: Browser, name: string): Promise<Person> {
  const baseURL = base.info().project.use.baseURL;
  const context = await browser.newContext();
  const account = { name, email: email(name), id: "" };
  const session = await body<Session>(
    await context.request.post("/api/auth/signup", {
      data: { name, email: account.email, password: PASSWORD },
      headers: { "Idempotency-Key": crypto.randomUUID() },
    }),
  );
  account.id = session.user.id;
  const api = new Api(await requests.newContext({ baseURL }), account);
  return { api, context, page: await context.newPage() };
}

/**
 * The e2e tests import `test` from here. On a failure it prints what each open page shows,
 * because the CI log is the only place where the run can be read.
 */
export const test = base.extend<{ report: undefined }>({
  report: [
    async ({ browser }, use, info) => {
      await use(undefined);
      if (info.status === info.expectedStatus) return;
      for (const context of browser.contexts())
        for (const page of context.pages()) {
          const snapshot = await page
            .locator("body")
            .ariaSnapshot({ timeout: 2_000 })
            .catch(() => "(no snapshot)");
          console.log(`--- ${page.url()}\n${snapshot.slice(0, 6_000)}`);
        }
    },
    { auto: true },
  ],
});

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

/** Adds a sticky note with the keyboard: S picks the tool, Enter places it, and Escape ends the edit. */
export async function addSticky(page: Page, text: string): Promise<void> {
  await canvas(page).focus();
  await page.keyboard.press("s");
  await page.keyboard.press("Enter");
  const editor = page.getByRole("textbox", { name: "Object text" });
  await expect(editor).toBeFocused();
  await editor.fill(text);
  await page.keyboard.press("Escape");
}

/** Selects one object in the Objects panel and moves it right with the arrow key. */
export async function moveRight(page: Page, label: string): Promise<void> {
  await page.getByRole("tab", { name: "Objects" }).click();
  const row = page
    .getByRole("grid", { name: "Objects" })
    .getByRole("row", { name: label, exact: true });
  await row.click();
  await row.press("Enter");
  await expect(canvas(page)).toBeFocused();
  await page.keyboard.press("ArrowRight");
}

export async function stickyCount(page: Page): Promise<number> {
  await page.getByRole("tab", { name: "Objects" }).click();
  return objectRows(page, "Sticky note").count();
}
