import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../test/render";
import { MiniBoard } from "./MiniBoard";

/** jsdom has no layout, fonts, or media queries, so the test gives the board a width and asks for less motion. */
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(
        private readonly callback: (
          entries: { contentRect: { width: number } }[],
        ) => void,
      ) {}
      observe() {
        this.callback([{ contentRect: { width: 960 } }]);
      }
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => vi.unstubAllGlobals());

describe("MiniBoard", () => {
  it("moves a note with the arrow keys and names every note", async () => {
    const { container } = render(<MiniBoard />);
    const note = await screen.findByRole("button", {
      name: "Flaky checkout test",
    });
    expect(
      screen.getByRole("group", { name: "Sample board" }),
    ).toContainElement(note);
    const left = parseFloat(note.style.left);
    note.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(parseFloat(note.style.left)).toBe(left + 8);
    const top = parseFloat(note.style.top);
    await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
    expect(parseFloat(note.style.top)).toBe(top + 32);
    expect(note).toHaveFocus();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("groups the notes, says so, and mixes them up again", async () => {
    render(<MiniBoard />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Group these notes" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Mo grouped the notes into Releases, Tests and Meetings.",
    );
    const release = screen.getByRole("button", {
      name: "Release went out on Friday",
    });
    const rollback = screen.getByRole("button", {
      name: "No rollback this time",
    });
    expect(release.style.left).toBe(rollback.style.left);

    await userEvent.click(
      screen.getByRole("button", { name: "Mix them up again" }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "The notes are mixed up again.",
    );
    expect(release.style.left).not.toBe(rollback.style.left);
  });
});
