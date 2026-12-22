import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Maximize } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render";
import { PaletteOverlays } from "./PaletteOverlays";
import { matches } from "../features/palette/filter";
import {
  PaletteProvider,
  usePaletteActions,
} from "../features/palette/PaletteProvider";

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
  it("opens with Ctrl K, filters the actions, and says when nothing matches", async () => {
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
