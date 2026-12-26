import { createObject } from "@mirro/board-model";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubTouchFirst } from "../../test/touch";
import { createCanvasSession } from "./session";
import { StartHint } from "./StartHint";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";
const TITLE = { name: "Your board is ready" };

function setup() {
  const session = createCanvasSession("board-1");
  session.scene.connect();
  const add = (createdBy = USER) =>
    act(() => {
      createObject(
        session.doc,
        { type: "sticky", x: 0, y: 0, w: 100, h: 100, text: "" },
        { createdBy },
      );
    });
  const view = (synced: boolean, canEdit = true) => (
    <StartHint
      scene={session.scene}
      userId={USER}
      canEdit={canEdit}
      synced={synced}
    />
  );
  return { session, add, view };
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("StartHint", () => {
  it("waits for the server copy, so a full board that looked empty never shows it", () => {
    const { add, view } = setup();
    const { rerender } = render(view(false));
    expect(screen.queryByRole("heading", TITLE)).toBeNull();
    add("someone-else");
    add("someone-else");
    rerender(view(true));
    expect(screen.queryByRole("heading", TITLE)).toBeNull();
  });

  it("stays while the user practises, then leaves for good after their third object", () => {
    const { add, view } = setup();
    const { unmount } = render(view(true));
    expect(screen.getByRole("heading", TITLE)).toBeVisible();
    add();
    add();
    expect(screen.getByRole("heading", TITLE)).toBeVisible();
    add();
    expect(screen.queryByRole("heading", TITLE)).toBeNull();
    unmount();

    render(setup().view(true));
    expect(screen.queryByRole("heading", TITLE)).toBeNull();
  });

  it("does not come back after Got it", async () => {
    const { view } = setup();
    const { unmount } = render(view(true));
    await userEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("heading", TITLE)).toBeNull();
    unmount();
    render(setup().view(true));
    expect(screen.queryByRole("heading", TITLE)).toBeNull();
  });

  it("does not show to people who cannot edit", () => {
    render(setup().view(true, false));
    expect(screen.queryByRole("heading", TITLE)).toBeNull();
  });

  it("teaches keys with a keyboard and mouse", () => {
    stubTouchFirst(false);
    render(setup().view(true));
    expect(screen.getByText("Press S and click to add a note.")).toBeVisible();
    expect(screen.getByText("Press ? for all shortcuts.")).toBeVisible();
    expect(screen.queryByText(/Pinch/)).toBeNull();
  });

  it("teaches gestures on a touch device and mentions no keys", () => {
    stubTouchFirst(true);
    render(setup().view(true));
    expect(
      screen.getByText("Tap the sticky note tool, then tap the board."),
    ).toBeVisible();
    expect(
      screen.getByText("Drag with two fingers to move around."),
    ).toBeVisible();
    expect(screen.getByText("Press and hold for more actions.")).toBeVisible();
    expect(screen.queryByText(/Space|shortcuts|Press S/)).toBeNull();
  });
});
