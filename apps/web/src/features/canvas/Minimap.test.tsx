import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { Minimap } from "./Minimap";
import { Scene } from "./scene";
import { createCanvasStore } from "./store";

function setup() {
  const store = createCanvasStore({ x: 0, y: 0, zoom: 1 });
  const host = document.createElement("div");
  vi.spyOn(host, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(host, "clientHeight", "get").mockReturnValue(400);
  render(
    <Minimap
      scene={new Scene(new Y.Doc())}
      store={store}
      host={{ current: host }}
    />,
  );
  return store;
}

describe("Minimap", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    // jsdom has no 2D canvas. The map still takes input without a drawing.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("moves the view a quarter of its size per arrow key, and a whole view with Shift", () => {
    const store = setup();
    store.getState().follow(4);
    const map = screen.getByRole("application", { name: "Board map" });
    fireEvent.keyDown(map, { key: "ArrowRight" });
    expect(store.getState().camera).toEqual({ x: 200, y: 0, zoom: 1 });
    expect(store.getState().following).toBeNull();
    fireEvent.keyDown(map, { key: "ArrowUp", shiftKey: true });
    expect(store.getState().camera).toEqual({ x: 200, y: -400, zoom: 1 });
  });

  it("remembers that the map is hidden", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Hide map" }));
    expect(screen.queryByRole("application")).not.toBeInTheDocument();
    expect(localStorage.getItem("mirro.minimap")).toBe("hidden");
    await userEvent.click(screen.getByRole("button", { name: "Show map" }));
    expect(
      screen.getByRole("application", { name: "Board map" }),
    ).toBeVisible();
    expect(localStorage.getItem("mirro.minimap")).toBe("shown");
  });
});
