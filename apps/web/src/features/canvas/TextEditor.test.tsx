import { createObject, updateObject } from "@mirro/board-model";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createCanvasSession } from "./session";
import { TextEditor } from "./TextEditor";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";

function editing() {
  const session = createCanvasSession("board-1");
  const { doc, scene, store } = session;
  const disconnect = scene.connect();
  render(<TextEditor doc={doc} scene={scene} store={store} />);
  let id = "";
  act(() => {
    id = createObject(
      doc,
      { type: "sticky", x: 0, y: 0, w: 200, h: 100 },
      { createdBy: USER },
    );
    store.getState().select([id]);
    store.getState().edit(id);
  });
  return { session, id, disconnect };
}

describe("TextEditor", () => {
  it("keeps what the user types in a sticky made after load", async () => {
    const { disconnect } = editing();
    const field = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "Object text",
    });
    await userEvent.type(field, "Plan");
    expect(field.value).toBe("Plan");
    disconnect();
  });

  it("puts the caret at the end of the text of an existing note", async () => {
    const { session, id, disconnect } = editing();
    // A browser puts the caret at the start of a textarea that it focuses for the first time.
    const focus = vi
      .spyOn(HTMLTextAreaElement.prototype, "focus")
      .mockImplementation(function (this: HTMLTextAreaElement) {
        HTMLElement.prototype.focus.call(this);
        this.setSelectionRange(0, 0);
      });
    act(() => {
      session.store.getState().edit(null);
    });
    act(() => {
      updateObject(session.doc, id, { text: "editing note" });
    });
    act(() => {
      session.store.getState().edit(id);
    });
    const field = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "Object text",
    });
    expect(field.selectionStart).toBe("editing note".length);
    expect(field.selectionEnd).toBe("editing note".length);
    await userEvent.keyboard("!");
    expect(field.value).toBe("editing note!");
    focus.mockRestore();
    disconnect();
  });

  it("shows text that changes in the document while the editor is open", () => {
    const { session, id, disconnect } = editing();
    act(() => {
      updateObject(session.doc, id, { text: "Draft" }, { origin: "remote" });
    });
    expect(
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Object text" })
        .value,
    ).toBe("Draft");
    disconnect();
  });
});
