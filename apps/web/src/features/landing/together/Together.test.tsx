import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../../test/render";
import { frameAt, STILL_SECONDS } from "./script";
import { Together } from "./Together";

let reduced = true;
let intersect: (visible: boolean) => void = () => undefined;

beforeEach(() => {
  reduced = true;
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      get matches() {
        return reduced;
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        intersect = (visible) => callback([{ isIntersecting: visible }]);
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

const board = () => (
  <Together>
    <p>Everyone sees every change.</p>
  </Together>
);

describe("Together", () => {
  it("draws one still frame with cursors mid-action under reduced motion", async () => {
    const frames = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(board());
    const still = frameAt(STILL_SECONDS);

    expect(container.querySelector("[data-typed]")).toHaveTextContent(
      still.phones.text,
    );
    expect(still.phones.text).not.toBe("");
    const ship = container.querySelector<HTMLElement>('[data-note="ship"]');
    expect(ship?.style.getPropertyValue("--x")).toBe(still.ship.x.toFixed(1));
    expect(ship).toHaveAttribute("data-lifted");
    for (const name of ["Priya", "Kofi", "Mei", "Sam"]) {
      expect(
        screen.getByText(name, { selector: ".together-tag" }),
      ).toBeVisible();
    }

    intersect(true);
    expect(frames).not.toHaveBeenCalled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("names the scene once, and hides the drawing from screen readers", () => {
    const { container } = render(board());
    const picture = screen.getByRole("img", {
      name: "Four people edit one board at once. Each has a named cursor in their own color.",
    });
    expect(picture.querySelector(".together-board")).not.toBeNull();
    expect(container.querySelectorAll("[role=img]")).toHaveLength(1);
    expect(picture.querySelector("[aria-hidden=true]")).not.toBeNull();
  });

  it("plays only while it is on screen and the tab is visible", () => {
    reduced = false;
    const frames = vi.spyOn(window, "requestAnimationFrame");
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const { container } = render(board());
    const root = container.querySelector("[data-paused]");
    expect(root).not.toBeNull();
    expect(frames).not.toHaveBeenCalled();

    act(() => intersect(true));
    expect(frames).toHaveBeenCalledTimes(1);
    expect(root).not.toHaveAttribute("data-paused");

    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(root).toHaveAttribute("data-paused");
    expect(cancel).toHaveBeenCalled();

    hidden.mockReturnValue(false);
    act(() => intersect(false));
    expect(root).toHaveAttribute("data-paused");
  });
});
