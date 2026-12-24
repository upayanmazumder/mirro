import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createCanvasStore } from "./store";
import { ToolSheet } from "./ToolDock";

describe("ToolSheet", () => {
  it("picks each drawing tool that the phone dock has no room for", async () => {
    const store = createCanvasStore({ x: 0, y: 0, zoom: 1 });
    const onPick = vi.fn();
    render(<ToolSheet session={{ store }} onPick={onPick} />);
    const tools = screen.getByRole("radiogroup", { name: "Drawing tools" });
    expect(
      within(tools)
        .getAllByRole("radio")
        .map((radio) => radio.textContent),
    ).toEqual(["Rectangle", "Ellipse", "Text", "Connector", "Frame", "Pen"]);

    for (const [name, id] of [
      ["Rectangle", "rect"],
      ["Ellipse", "ellipse"],
      ["Text", "text"],
      ["Connector", "connector"],
      ["Frame", "frame"],
      ["Pen", "pen"],
    ] as const) {
      await userEvent.click(within(tools).getByRole("radio", { name }));
      expect(store.getState().tool).toBe(id);
      // The sheet marks the active tool, so a person who opens it again sees which one it is.
      expect(within(tools).getByRole("radio", { name })).toBeChecked();
    }
    expect(onPick).toHaveBeenCalledTimes(6);
  });
});
