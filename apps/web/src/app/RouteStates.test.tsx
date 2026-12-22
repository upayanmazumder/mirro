import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../api/errors";
import { ErrorPage, PENDING_DELAY_MS, PendingPage } from "./RouteStates";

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

  it("keeps Try again for other failures", async () => {
    renderError(new ApiError("service_unavailable"));
    expect(
      await screen.findByRole("button", { name: "Try again" }),
    ).toBeVisible();
  });
});
