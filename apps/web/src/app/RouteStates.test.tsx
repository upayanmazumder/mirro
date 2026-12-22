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
import { PENDING_DELAY_MS, PendingPage } from "./RouteStates";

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
