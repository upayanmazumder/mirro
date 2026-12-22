import { renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { RealtimeEvent, Version } from "../../api/gen";
import { configureClient } from "../../api/client";
import {
  axeViolations,
  jsonResponse,
  renderWithProviders,
} from "../../test/render";
import { toasts } from "../../ui/Toasts";
import { HistoryPanel } from "./HistoryPanel";
import { localRestores, restoredBySomeone, type EventSource } from "./restore";
import { useHistoryEvents } from "./useHistoryEvents";

configureClient();

// jsdom has no fonts or 2D canvas, so the restore previews paint nothing.
beforeAll(() => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

const boardId = "7d1f5a40-0c3e-4b8a-9f61-2a4b6c8d0e12";
const olive = {
  id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  email: "olive@mirro.demo",
  name: "Olive",
  avatar_url: null,
};
const manual: Version = {
  id: "5c2e9b71-3a4d-4f6e-8b0c-1d2e3f4a5b6c",
  board_id: boardId,
  name: "Before the workshop",
  kind: "manual",
  object_count: 12,
  created_by: olive.id,
  created_at: "2026-12-21T10:00:00Z",
};
const auto: Version = {
  ...manual,
  id: "6d3f0c82-4b5e-4a7f-9c1d-2e3f4a5b6c7d",
  name: null,
  kind: "auto",
  object_count: 1,
  created_by: null,
};

function stubApi() {
  const fetch = vi.fn((request: Request) => {
    const path = new URL(request.url).pathname;
    if (path.endsWith("/restore")) {
      return Promise.resolve(
        jsonResponse(200, { pre_restore_version_id: auto.id }),
      );
    }
    if (path.endsWith("/objects")) {
      return Promise.resolve(jsonResponse(200, { objects: [] }));
    }
    if (path.endsWith("/versions") && request.method === "POST") {
      return Promise.resolve(jsonResponse(201, manual));
    }
    if (path.endsWith("/versions")) {
      return Promise.resolve(
        jsonResponse(200, { items: [manual, auto], next_cursor: null }),
      );
    }
    return Promise.resolve(
      jsonResponse(200, {
        items: [{ user: olive, role: "editor" }],
        next_cursor: null,
      }),
    );
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const requests = (fetch: ReturnType<typeof stubApi>, suffix: string) =>
  fetch.mock.calls
    .map(([request]) => request)
    .filter((request) => new URL(request.url).pathname.endsWith(suffix));

describe("HistoryPanel", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    toasts.clear();
  });

  it("lists each version with its kind, author, and object count, and passes axe", async () => {
    stubApi();
    const { container } = renderWithProviders(
      <HistoryPanel boardId={boardId} canSave canRestore doc={null} />,
    );
    const list = await screen.findByRole("list", { name: "Saved versions" });
    const [first, second] = within(list).getAllByRole("listitem");
    expect(first).toHaveTextContent("Before the workshop");
    await waitFor(() =>
      expect(first).toHaveTextContent("Saved version · Olive · 12 objects"),
    );
    expect(second).toHaveTextContent("Automatic version · Mirro · 1 object");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("hides the save and restore controls without the capabilities", async () => {
    stubApi();
    renderWithProviders(
      <HistoryPanel
        boardId={boardId}
        canSave={false}
        canRestore={false}
        doc={null}
      />,
    );
    await screen.findByRole("list", { name: "Saved versions" });
    expect(screen.queryByRole("button", { name: "Save version" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
  });

  it("saves a version with one Idempotency-Key and the typed name", async () => {
    const fetch = stubApi();
    renderWithProviders(
      <HistoryPanel boardId={boardId} canSave canRestore doc={null} />,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Save version" }),
    );
    await userEvent.type(screen.getByLabelText(/Version name/), "Draft 2");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [save] = requests(fetch, "/versions").filter(
      (request) => request.method === "POST",
    );
    expect(save?.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(await save?.json()).toEqual({ name: "Draft 2" });
  });

  it("warns before a restore, then shows one toast with Undo to the restorer", async () => {
    const fetch = stubApi();
    renderWithProviders(
      <HistoryPanel boardId={boardId} canSave canRestore doc={null} />,
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Restore Before the workshop",
      }),
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Restore “Before the workshop”?");
    expect(dialog).toHaveTextContent(
      "This replaces the board for everyone. Your current board is saved as a version first.",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Restore" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(requests(fetch, "/restore")).toHaveLength(1);
    const [toast] = toasts.visibleToasts;
    expect(toast?.content.title).toBe("Version restored");
    // The realtime event for this restore must not add a second toast.
    expect(localRestores.take(manual.id)).toBe(true);

    // Undo restores the board that the server saved just before the restore.
    toast?.content.action?.onAction();
    await waitFor(() => expect(requests(fetch, "/restore")).toHaveLength(2));
    expect(
      new URL(requests(fetch, "/restore")[1]?.url ?? "", "http://x").pathname,
    ).toContain(`/versions/${auto.id}/restore`);
    await waitFor(() =>
      expect(toasts.visibleToasts.map((item) => item.content.title)).toContain(
        "Restore undone",
      ),
    );
    expect(localRestores.take(auto.id)).toBe(true);
  });
});

describe("useHistoryEvents", () => {
  afterEach(() => toasts.clear());

  function setup() {
    let listener: ((event: RealtimeEvent) => void) | undefined;
    const events: EventSource = {
      onEvent: (next) => {
        listener = next;
        return () => {
          listener = undefined;
        };
      },
    };
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const hook = renderHook(() => useHistoryEvents(boardId, events), {
      wrapper,
    });
    return {
      emit: (event: RealtimeEvent) => listener?.(event),
      invalidate,
      hook,
    };
  }

  it("refetches versions and shows a toast when someone else restores", () => {
    const { emit, invalidate } = setup();
    emit({ type: "board.restored", board_id: boardId, version_id: manual.id });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(toasts.visibleToasts.map((toast) => toast.content)).toEqual([
      restoredBySomeone,
    ]);
  });

  it("skips the toast for a restore that this tab started", () => {
    const { emit } = setup();
    localRestores.add(manual.id);
    emit({ type: "board.restored", board_id: boardId, version_id: manual.id });
    expect(toasts.visibleToasts).toEqual([]);
  });

  it("refetches on a new version and ignores other boards", () => {
    const { emit, invalidate, hook } = setup();
    emit({ type: "version.created", board_id: "other", version_id: auto.id });
    expect(invalidate).not.toHaveBeenCalled();
    emit({ type: "version.created", board_id: boardId, version_id: auto.id });
    expect(invalidate).toHaveBeenCalledTimes(1);
    hook.unmount();
    emit({ type: "version.created", board_id: boardId, version_id: auto.id });
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
