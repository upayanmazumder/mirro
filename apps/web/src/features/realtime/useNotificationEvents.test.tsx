import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configQuery } from "../../api/client";
import {
  NotificationEventsProvider,
  useNotificationEvents,
} from "./useNotificationEvents";

const ticket = vi.hoisted(() => vi.fn(() => Promise.resolve("t1")));
vi.mock("./ticket", () => ({
  notificationTicket: ticket,
  notificationSocketUrl: () => (value: string) =>
    `wss://sync.test/v1/notifications?ticket=${value}`,
}));

const opened: string[] = [];
class FakeSocket {
  binaryType = "blob";
  onopen: (() => void) | null = null;
  onmessage: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    opened.push(url);
  }
  close() {
    this.onclose = null;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  opened.length = 0;
  ticket.mockClear();
});

const noop = () => undefined;

/** Stands in for a header bell: it listens while its page shows. */
function Bell({ page }: { page: string }) {
  useNotificationEvents(noop);
  return <h1>{page}</h1>;
}

describe("NotificationEventsProvider", () => {
  it("keeps one socket while people move between an app page and a board", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const queryClient = new QueryClient();
    queryClient.setQueryData(configQuery().queryKey, {
      api_url: "https://api.test",
      sync_url: "wss://sync.test",
    } as never);
    const root = createRootRoute({ component: Outlet });
    const layout = createRoute({
      getParentRoute: () => root,
      id: "signed-in",
      component: () => (
        <NotificationEventsProvider>
          <Outlet />
        </NotificationEventsProvider>
      ),
    });
    const home = createRoute({
      getParentRoute: () => layout,
      path: "/",
      component: () => <Bell page="Home" />,
    });
    const board = createRoute({
      getParentRoute: () => layout,
      path: "/b",
      component: () => <Bell page="Board" />,
    });
    const history = createMemoryHistory({ initialEntries: ["/"] });
    const router = createRouter({
      routeTree: root.addChildren([layout.addChildren([home, board])]),
      history,
    });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "Home" });
    await waitFor(() => expect(opened).toHaveLength(1));

    // The app router's route types do not know these test routes, so the test moves through the history.
    act(() => history.push("/b"));
    await screen.findByRole("heading", { name: "Board" });
    act(() => history.push("/"));
    await screen.findByRole("heading", { name: "Home" });

    expect(ticket).toHaveBeenCalledTimes(1);
    expect(opened).toHaveLength(1);
  });
});
