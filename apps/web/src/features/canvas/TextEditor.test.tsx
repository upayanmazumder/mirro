import { createObject, deleteObjects, updateObject } from "@mirro/board-model";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { Toasts, toasts } from "../../ui/Toasts";
import { createCanvasSession } from "./session";
import { TextEditor } from "./TextEditor";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";

function editing() {
  const session = createCanvasSession("board-1");
  const { doc, scene, store } = session;
  const disconnect = scene.connect();
  render(
    <>
      <TextEditor doc={doc} scene={scene} store={store} />
      <Toasts />
    </>,
  );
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
  afterEach(() => toasts.clear());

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

  it("closes and says so when someone else deletes the note being edited", async () => {
    const { session, id, disconnect } = editing();
    const field = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "Object text",
    });
    await userEvent.type(field, "Plan");
    // The other person's change arrives as an update from outside this doc, as the realtime provider applies it.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(session.doc));
    other.on("update", (update: Uint8Array) =>
      Y.applyUpdate(session.doc, update, "remote"),
    );
    act(() => {
      deleteObjects(other, [id]);
    });
    expect(
      screen.queryByRole("textbox", { name: "Object text" }),
    ).not.toBeInTheDocument();
    expect(session.store.getState().editing).toBeNull();
    expect(await screen.findByText("Someone deleted this note.")).toBeVisible();
    disconnect();
  });

  it("stays quiet when this browser removes the empty text object it was editing", () => {
    const { session, disconnect } = editing();
    let text = "";
    act(() => {
      text = createObject(
        session.doc,
        { type: "text", x: 0, y: 0, w: 200, h: 40 },
        { createdBy: USER },
      );
      session.store.getState().edit(text);
    });
    screen.getByRole("textbox", { name: "Object text" }).blur();
    expect(session.scene.get(text)).toBeUndefined();
    expect(
      screen.queryByText("Someone deleted this note."),
    ).not.toBeInTheDocument();
    disconnect();
  });
});
