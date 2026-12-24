import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Maximize } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../api/client";
import { session } from "../features/auth/session";
import {
  axeViolations,
  jsonResponse,
  renderWithProviders,
} from "../test/render";
import { stubTouchFirst } from "../test/touch";
import { PaletteOverlays } from "./PaletteOverlays";
import { matches } from "../features/palette/filter";
import {
  PaletteProvider,
  usePaletteActions,
} from "../features/palette/PaletteProvider";

configureClient();

/** The first open waits for the dialog chunk, which loads slowly while the whole suite runs. */
const LAZY_LOAD = { timeout: 10_000 };

function BoardActions({ onFit }: { onFit: () => void }) {
  usePaletteActions([
    { id: "fit", name: "Fit the board", icon: Maximize, onAction: onFit },
  ]);
  return null;
}

function renderPalette(onFit = vi.fn()) {
  renderWithProviders(
    <PaletteProvider>
      <button type="button">Before</button>
      <input aria-label="Note" />
      <BoardActions onFit={onFit} />
      <PaletteOverlays />
    </PaletteProvider>,
  );
  return onFit;
}

async function openPalette() {
  const before = await screen.findByRole("button", { name: "Before" });
  before.focus();
  await userEvent.keyboard("{Control>}k{/Control}");
  return { before, dialog: await screen.findByRole("dialog", {}, LAZY_LOAD) };
}

describe("matches", () => {
  it("finds every word in any order, ignoring case and accents", () => {
    expect(matches("Switch to dark theme", "THEME dark")).toBe(true);
    expect(matches("Résumé review", "resume")).toBe(true);
    expect(matches("Switch to dark theme", "light")).toBe(false);
    expect(matches("Anything", "   ")).toBe(true);
  });
});

describe("CommandPalette", () => {
  afterEach(() => vi.unstubAllGlobals());

  it(
    "opens with Ctrl K, filters the actions, and says when nothing matches",
    async () => {
      renderPalette();
      const { dialog } = await openPalette();
      const search = screen.getByRole("searchbox", {
        name: "Search boards and actions",
      });
      expect(search).toHaveFocus();
      expect(dialog).toHaveTextContent("Switch to light theme");

      await userEvent.type(search, "dark");
      expect(
        screen.getByRole("menuitem", { name: "Switch to dark theme" }),
      ).toBeVisible();
      expect(
        screen.queryByRole("menuitem", { name: "Switch to light theme" }),
      ).not.toBeInTheDocument();

      await userEvent.clear(search);
      await userEvent.type(search, "zzz");
      expect(screen.getByText("Nothing matches “zzz”.")).toBeVisible();
      expect(
        screen.queryByRole("menuitem", { name: /theme/ }),
      ).not.toBeInTheDocument();
    },
    LAZY_LOAD.timeout * 2,
  );

  it("has no axe violations when nothing matches", async () => {
    renderPalette();
    const { dialog } = await openPalette();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search boards and actions" }),
      "zzz",
    );
    expect(screen.getByText("Nothing matches “zzz”.")).toBeVisible();
    expect(await axeViolations(dialog)).toEqual([]);
  }, 20_000);

  it("lists the keyboard shortcuts action only without touch", async () => {
    renderPalette();
    await openPalette();
    await userEvent.keyboard("shortcuts");
    expect(
      screen.getByRole("menuitem", { name: /Show keyboard shortcuts/ }),
    ).toBeVisible();
  });

  it("leaves out the keyboard shortcuts action on a touch device", async () => {
    stubTouchFirst(true);
    renderPalette();
    await openPalette();
    await userEvent.keyboard("shortcuts");
    expect(screen.getByText("Nothing matches “shortcuts”.")).toBeVisible();
    expect(
      screen.queryByRole("menuitem", { name: /Show keyboard shortcuts/ }),
    ).toBeNull();
  });

  it("closes with Escape and gives focus back to where it was", async () => {
    renderPalette();
    const { before } = await openPalette();
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(before).toHaveFocus());
  });

  it("runs an action that the board page added, then closes", async () => {
    const onFit = renderPalette();
    await openPalette();
    await userEvent.keyboard("fit");
    expect(
      screen.getByRole("menuitem", { name: "Fit the board" }),
    ).toBeVisible();
    await userEvent.keyboard("{Enter}");
    expect(onFit).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
});

describe("CommandPalette board search", () => {
  const olive = {
    id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
    email: "olive@mirro.demo",
    name: "Olive",
    avatar_url: null,
  };
  const workspace = {
    id: "11111111-2222-4333-8444-555555555555",
    name: "Mirro demo",
    icon: null,
    color: "tomato",
    created_by: olive.id,
    created_at: "2026-12-01T10:00:00Z",
    role: "owner",
    capabilities: [],
  };
  const board = {
    id: "7d1f5a40-0c3e-4b8a-9f61-2a4b6c8d0e12",
    workspace_id: workspace.id,
    name: "URL shortener design",
    template: "retro",
    created_by: olive.id,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    preview_updated_at: null,
    role: "owner",
    capabilities: [],
  };

  /** Answers the board search only when the test calls `answer`, so the test controls how long it takes. */
  function stubSlowSearch(found: unknown[]) {
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const searches: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        if (url.pathname === "/api/workspaces")
          return jsonResponse(200, { items: [workspace], next_cursor: null });
        if (url.pathname.endsWith("/boards")) {
          searches.push(url.searchParams.get("q") ?? "");
          await answered;
          return jsonResponse(200, { items: found, next_cursor: null });
        }
        return jsonResponse(200, {});
      }),
    );
    return { answer, searches };
  }

  afterEach(async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null)));
    await session.signOut();
    vi.unstubAllGlobals();
  });

  it("does not say nothing matches while the board search is still running", async () => {
    session.signIn({
      access_token: "token",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      user: olive,
    });
    const { answer, searches } = stubSlowSearch([]);
    renderPalette();
    await openPalette();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search boards and actions" }),
      "zzz",
    );
    // Typing stops, the search starts after its short pause, and no answer has come yet.
    await waitFor(() => expect(searches).toEqual(["zzz"]));
    expect(screen.queryByText(/Nothing matches/)).not.toBeInTheDocument();
    expect(screen.getByText("Searching")).toBeVisible();

    answer();
    expect(await screen.findByText("Nothing matches “zzz”.")).toBeVisible();
    expect(screen.queryByText("Searching")).not.toBeInTheDocument();
  });

  it("lists the boards that the search finds without ever saying nothing matches", async () => {
    session.signIn({
      access_token: "token",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      user: olive,
    });
    const { answer } = stubSlowSearch([board]);
    renderPalette();
    await openPalette();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search boards and actions" }),
      "url",
    );
    expect(screen.queryByText(/Nothing matches/)).not.toBeInTheDocument();
    answer();
    expect(
      await screen.findByRole("menuitem", { name: /URL shortener design/ }),
    ).toBeVisible();
    expect(screen.queryByText(/Nothing matches/)).not.toBeInTheDocument();
  });

  it("never mounts the empty text while a one step query waits for its boards", async () => {
    session.signIn({
      access_token: "token",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      user: olive,
    });
    const { answer, searches } = stubSlowSearch([board]);
    renderPalette();
    const { dialog } = await openPalette();
    const search = screen.getByRole("searchbox", {
      name: "Search boards and actions",
    });
    // Like the QA probe, read the text of every element that was added or removed, and every text change,
    // since a flash can end within one frame.
    const mounted: string[] = [];
    const watcher = new MutationObserver((records) => {
      for (const record of records)
        for (const node of [
          ...record.addedNodes,
          ...record.removedNodes,
          ...(record.type === "characterData" ? [record.target] : []),
        ])
          if (node.textContent?.includes("Nothing matches"))
            mounted.push(node.textContent);
    });
    watcher.observe(dialog, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    search.focus();
    await userEvent.paste("url");
    await waitFor(() => expect(searches).toEqual(["url"]));
    answer();
    expect(
      await screen.findByRole("menuitem", { name: /URL shortener design/ }),
    ).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 50));
    watcher.disconnect();
    expect(mounted).toEqual([]);
  });
});

describe("ShortcutsSheet", () => {
  it("opens with ? outside text fields and lists the tool keys", async () => {
    renderPalette();
    await userEvent.type(
      await screen.findByRole("textbox", { name: "Note" }),
      "?",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    screen.getByRole("button", { name: "Before" }).focus();
    await userEvent.keyboard("?");
    const sheet = await screen.findByRole(
      "dialog",
      { name: "Keyboard shortcuts" },
      LAZY_LOAD,
    );
    const sticky = within(sheet).getByText("Sticky note");
    expect(sticky.nextElementSibling).toHaveTextContent("S");
    expect(sheet).toHaveTextContent("Find anything");
  });
});
