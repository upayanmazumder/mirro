import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations, renderWithProviders } from "../../test/render";
import { PaletteProvider, usePalette } from "../palette/PaletteProvider";
import { AccountMenu } from "./AccountMenu";

const user = {
  id: "u1",
  email: "olive@mirro.test",
  name: "Olive Owner",
  avatar_url: null,
};

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.contrast;
  // jsdom has no matchMedia. The system theme stays light.
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stands in for the app's shortcuts sheet, which lives outside this feature. */
function ShortcutsProbe() {
  const { shortcutsOpen } = usePalette();
  return shortcutsOpen ? <p>Shortcuts are open</p> : null;
}

function renderMenu(trigger?: "avatar" | "settings") {
  return renderWithProviders(
    <PaletteProvider>
      <AccountMenu user={user} trigger={trigger} />
      <ShortcutsProbe />
    </PaletteProvider>,
  );
}

describe("AccountMenu", () => {
  it("switches the theme and keeps the choice for the next visit", async () => {
    renderMenu();
    await userEvent.click(
      await screen.findByRole("button", { name: "Account" }),
    );
    expect(screen.getByText("olive@mirro.test")).toBeVisible();
    await userEvent.click(screen.getByRole("menuitem", { name: "Theme" }));
    expect(
      screen.getByRole("menuitemradio", { name: "System" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(await axeViolations(document.body)).toEqual([]);
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Dark" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("mirro.theme")).toBe("dark");
    await userEvent.click(screen.getByRole("button", { name: "Account" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Theme" }));
    expect(screen.getByRole("menuitemradio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("turns high contrast on and off", async () => {
    renderMenu();
    await userEvent.click(
      await screen.findByRole("button", { name: "Account" }),
    );
    // The menu stays open after a toggle, so people see the new state.
    const item = screen.getByRole("menuitemcheckbox", {
      name: "High contrast",
    });
    await userEvent.click(item);
    expect(document.documentElement.dataset.contrast).toBe("more");
    expect(item).toHaveAttribute("aria-checked", "true");
    await userEvent.click(item);
    expect(document.documentElement.dataset.contrast).toBe("normal");
  });

  it("opens the keyboard shortcuts", async () => {
    renderMenu();
    await userEvent.click(
      await screen.findByRole("button", { name: "Account" }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Keyboard shortcuts" }),
    );
    expect(await screen.findByText("Shortcuts are open")).toBeVisible();
  });

  it("opens from a gear button named Settings when the header already shows the avatar", async () => {
    renderMenu("settings");
    expect(screen.queryByRole("button", { name: "Account" })).toBeNull();
    await userEvent.click(
      await screen.findByRole("button", { name: "Settings" }),
    );
    expect(screen.getByText("olive@mirro.test")).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  });
});
