import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../api/client";
import { ApiError } from "../api/errors";
import shellHtml from "../../index.html?raw";
import { jsonResponse } from "../test/render";
import {
  ErrorPage,
  PENDING_DELAY_MS,
  PendingPage,
  RETRY_EVERY_MS,
  TransitionPage,
  UNREACHABLE_AFTER_MS,
} from "./RouteStates";

configureClient();

// The app's TypeScript library predates Promise.withResolvers, so these use the constructor.
function sleep(ms: number): Promise<unknown> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("PendingPage", () => {
  it("shows nothing for a page that loads within the delay, then Mo and a status", async () => {
    const root = createRootRoute({ component: Outlet });
    const home = createRoute({
      getParentRoute: () => root,
      path: "/",
      component: () => <h1>Home</h1>,
    });
    const slow = createRoute({
      getParentRoute: () => root,
      path: "/slow",
      // The loader never finishes, so the test sees only the loading state.
      loader: () => new Promise<never>(() => undefined),
      component: () => <h1>Slow</h1>,
    });
    const history = createMemoryHistory({ initialEntries: ["/"] });
    const router = createRouter({
      routeTree: root.addChildren([home, slow]),
      history,
      defaultPendingMs: PENDING_DELAY_MS,
      defaultPendingComponent: PendingPage,
    });
    render(<RouterProvider router={router} />);
    await screen.findByRole("heading", { name: "Home" });

    // The app router's route types do not know this test route, so the test moves through the history.
    act(() => history.push("/slow"));
    await act(() => sleep(PENDING_DELAY_MS - 100));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Home" })).toBeVisible();

    expect(
      await screen.findByRole("status", {}, { timeout: PENDING_DELAY_MS * 3 }),
    ).toHaveTextContent("Loading");
  });
});

describe("TransitionPage", () => {
  it("shows Mo flying and keeps the word Loading for screen readers only", () => {
    const { container } = render(<TransitionPage />);
    expect(container.querySelector(".mo-flight .mo.mo-fly")).not.toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(screen.getByText("Loading")).toHaveClass("sr-only");
  });

  // Elements with their sorted attributes, without the whitespace between tags.
  function shape(node: Element): string {
    const attributes = [...node.attributes]
      .map(({ name, value }) => `${name}="${value}"`)
      .sort()
      .join(" ");
    const children = [...node.children].map(shape).join("");
    const text = node.children.length === 0 ? node.textContent : "";
    return `<${node.tagName.toLowerCase()} ${attributes}>${text}${children}</>`;
  }

  it("matches the Mo that index.html paints before the app loads", () => {
    const shell = new DOMParser()
      .parseFromString(shellHtml, "text/html")
      .querySelector(".mo-transition-status");
    const { container } = render(<TransitionPage />);
    const page = container.querySelector(".mo-transition-status");
    if (shell === null || page === null)
      throw new Error("A transition is missing.");
    expect(shape(page)).toBe(shape(shell));
  });
});

describe("ErrorPage", () => {
  function renderError(error: unknown) {
    const root = createRootRoute({
      component: () => (
        <ErrorPage
          error={error as Error}
          reset={() => undefined}
          info={undefined}
        />
      ),
    });
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    return render(<RouterProvider router={router} />);
  }

  it("shows the not-found state for a board that does not exist", async () => {
    renderError(new ApiError("board_not_found"));
    expect(
      await screen.findByRole("heading", { name: "We can't find this board" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("link", { name: "Go home" })).toBeVisible();
  });

  it("shows the not-found state for a workspace that does not exist", async () => {
    renderError(new ApiError("workspace_not_found"));
    expect(
      await screen.findByRole("heading", {
        name: "We can't find this workspace",
      }),
    ).toBeVisible();
  });

  it.each([
    "unauthenticated",
    "session_expired",
    "session_revoked",
    "token_expired",
  ] as const)(
    "shows the transition, not an error page, for %s",
    async (code) => {
      renderError(new ApiError(code));
      expect(await screen.findByRole("status")).toHaveTextContent("Loading");
      expect(
        screen.queryByRole("heading", { name: "This page did not load" }),
      ).not.toBeInTheDocument();
    },
  );

  it("keeps Try again for other failures", async () => {
    renderError(new ApiError("service_unavailable"));
    expect(
      await screen.findByRole("button", { name: "Try again" }),
    ).toBeVisible();
  });

  it("reloads once when a code file from an old version fails to load", async () => {
    const reload = vi.fn();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("location", { href: window.location.href, reload });
    sessionStorage.clear();
    const stale = new TypeError(
      "Failed to fetch dynamically imported module: http://localhost/assets/old.js",
    );
    const first = renderError(stale);
    // The reload is on its way to the page, so the transition shows instead of the error page.
    expect(await screen.findByRole("status")).toHaveTextContent("Loading");
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(reload).toHaveBeenCalledTimes(1);
    first.unmount();

    // A second failure right after the reload keeps the error page.
    renderError(stale);
    await screen.findByRole("heading", { name: "This page did not load" });
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("logs a browser crash and names it in the support details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const crash = new TypeError("Cannot read properties of undefined");
    renderError(crash);
    expect(
      await screen.findByText("TypeError: Cannot read properties of undefined"),
    ).toBeInTheDocument();
    expect(log).toHaveBeenCalledWith(crash);
    log.mockRestore();
  });
});

describe("when the server does not answer", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** A page whose loader fails like a dropped network until `restore` is called. */
  function renderFlakyPage() {
    let up = false;
    let loads = 0;
    const probes: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((request: Request) => {
        probes.push(new URL(request.url).pathname);
        return up
          ? Promise.resolve(jsonResponse(200, {}))
          : Promise.reject(new TypeError("Failed to fetch"));
      }),
    );
    const root = createRootRoute({ component: Outlet });
    const page = createRoute({
      getParentRoute: () => root,
      path: "/",
      loader: () => {
        loads += 1;
        if (!up) throw new ApiError("network_error");
      },
      component: () => <h1>Home</h1>,
    });
    const router = createRouter({
      routeTree: root.addChildren([page]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
      defaultPendingMs: PENDING_DELAY_MS,
      defaultPendingComponent: PendingPage,
      defaultErrorComponent: ErrorPage,
    });
    render(<RouterProvider router={router} />);
    return {
      restore: () => {
        up = true;
      },
      loads: () => loads,
      probes,
    };
  }

  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const message = () =>
    screen.queryByRole("heading", { name: "Mirro can't reach the server" });

  it("replaces Loading with Mo, a message, and Try again after 8 seconds", async () => {
    vi.useFakeTimers();
    const root = createRootRoute({ component: PendingPage });
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    render(<RouterProvider router={router} />);
    await advance(UNREACHABLE_AFTER_MS - 1_000);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(message()).not.toBeInTheDocument();

    await advance(1_000);
    expect(message()).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Check your connection. Mirro keeps trying.",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();
  });

  it("shows the same message when the request fails, keeps it while the server is down, and loads the page once it answers", async () => {
    vi.useFakeTimers();
    const flaky = renderFlakyPage();
    await advance(100);
    expect(message()).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Home" })).toBeNull();

    // The page asks the API on a timer. It does not reload, so no loading page flashes in between.
    const loads = flaky.loads();
    await advance(RETRY_EVERY_MS * 2);
    expect(flaky.probes).toEqual(["/api/config", "/api/config"]);
    expect(flaky.loads()).toBe(loads);
    expect(message()).toBeVisible();
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();

    flaky.restore();
    await advance(RETRY_EVERY_MS + 1_000);
    expect(screen.getByRole("heading", { name: "Home" })).toBeVisible();
    expect(message()).not.toBeInTheDocument();
  });

  it("asks again at once when the browser comes back online", async () => {
    vi.useFakeTimers();
    const flaky = renderFlakyPage();
    await advance(100);
    flaky.restore();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await advance(1_000);
    expect(screen.getByRole("heading", { name: "Home" })).toBeVisible();
  });

  it("loads again when Try again is pressed", async () => {
    vi.useFakeTimers();
    const flaky = renderFlakyPage();
    await advance(100);
    flaky.restore();
    await act(async () => {
      screen.getByRole("button", { name: "Try again" }).click();
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(screen.getByRole("heading", { name: "Home" })).toBeVisible();
  });
});
