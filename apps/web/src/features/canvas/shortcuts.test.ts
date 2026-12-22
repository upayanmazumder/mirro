import { createObject, objectsMap, readObject } from "@mirro/board-model";
import { describe, expect, it, vi } from "vitest";
import {
  NUDGE_STEP,
  placeShape,
  runShortcut,
  type ShortcutContext,
} from "./shortcuts";
import { createCanvasSession } from "./session";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";

function setup(overrides: Partial<ShortcutContext> = {}) {
  const session = createCanvasSession("board-1");
  const { doc, scene, store, undo } = session;
  scene.connect();
  undo.connect();
  const frame = createObject(
    doc,
    { type: "frame", x: 0, y: 0, w: 400, h: 400 },
    { createdBy: USER },
  );
  const child = createObject(
    doc,
    { type: "sticky", x: 10, y: 10, w: 50, h: 50, parent: frame },
    { createdBy: USER },
  );
  const ctx: ShortcutContext = {
    doc,
    scene,
    store,
    userId: USER,
    canEdit: true,
    undo,
    announce: vi.fn(),
    inCanvas: true,
    center: { x: 1000, y: 1000 },
    ...overrides,
  };
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", {
      key,
      cancelable: true,
      ...init,
    });
    runShortcut(event, ctx);
    return event;
  };
  const position = (id: string) => {
    const map = objectsMap(doc).get(id);
    const object = map === undefined ? null : readObject(map);
    return object === null ? null : { x: object.x, y: object.y };
  };
  return { ctx, doc, store, frame, child, press, position };
}

describe("runShortcut", () => {
  it("moves the selection and the children of a frame with the arrow keys", () => {
    const { store, frame, child, press, position } = setup();
    store.getState().select([frame]);
    expect(press("ArrowRight").defaultPrevented).toBe(true);
    press("ArrowDown", { shiftKey: true });
    expect(position(frame)).toEqual({ x: NUDGE_STEP, y: 1 });
    expect(position(child)).toEqual({ x: 10 + NUDGE_STEP, y: 11 });
  });

  it("undoes and redoes with Control Z and Control Shift Z", () => {
    const { store, child, press, position } = setup();
    store.getState().select([child]);
    press("ArrowLeft");
    // The edits fall inside one capture window, so one undo removes them all.
    press("z", { ctrlKey: true });
    expect(position(child)).toBeNull();
    press("Z", { metaKey: true, shiftKey: true });
    expect(position(child)).toEqual({ x: 10 - NUDGE_STEP, y: 10 });
  });

  it("clears a selection that undo removed", () => {
    const { store, child, press } = setup();
    store.getState().select([child]);
    press("z", { ctrlKey: true });
    expect(store.getState().selection).toEqual([]);
  });

  it("places a shape at the middle of the view with Enter and opens its editor", () => {
    const { doc, store, press, position } = setup();
    store.getState().setTool("sticky");
    expect(press("Enter").defaultPrevented).toBe(true);
    const [id] = store.getState().selection;
    expect(id).toBeDefined();
    expect(position(id ?? "")).toEqual({ x: 900, y: 900 });
    expect(store.getState().editing).toBe(id);
    expect(store.getState().tool).toBe("select");
    expect(objectsMap(doc).size).toBe(3);
  });

  it("adds a new note with S then Enter even while a note is selected", () => {
    const { doc, store, child, press } = setup();
    store.getState().select([child]);
    store.getState().setTool("sticky");
    press("Enter");
    const [id] = store.getState().selection;
    expect(id).not.toBe(child);
    expect(store.getState().editing).toBe(id);
    expect(objectsMap(doc).size).toBe(3);
  });

  it("edits the selected note with Enter when the Select tool is active", () => {
    const { store, child, press } = setup();
    store.getState().select([child]);
    press("Enter");
    expect(store.getState().editing).toBe(child);
  });

  it("steps a second note from the keyboard off the first one", () => {
    const { doc, store, press, position } = setup();
    const placed: string[] = [];
    for (let note = 0; note < 3; note += 1) {
      store.getState().setTool("sticky");
      press("Enter");
      const [id] = store.getState().selection;
      placed.push(id ?? "");
      store.getState().edit(null);
      store.getState().select([]);
    }
    expect(placed.map(position)).toEqual([
      { x: 900, y: 900 },
      { x: 916, y: 916 },
      { x: 932, y: 932 },
    ]);
    expect(objectsMap(doc).size).toBe(5);
  });

  it("keeps a note placed from a click spot where it was clicked", () => {
    const { ctx, store, position } = setup();
    placeShape(ctx, "sticky", { x: 1000, y: 1000 });
    placeShape(ctx, "sticky", { x: 1000, y: 1000 });
    const [id] = store.getState().selection;
    expect(position(id ?? "")).toEqual({ x: 900, y: 900 });
  });

  it("leaves keys alone when focus is outside the canvas", () => {
    const { store, child, press, position } = setup({ inCanvas: false });
    store.getState().select([child]);
    expect(press("ArrowRight").defaultPrevented).toBe(false);
    press("Delete");
    expect(position(child)).toEqual({ x: 10, y: 10 });
  });

  it("copies with Control C and pastes a selected copy with Control V", () => {
    const { doc, store, child, press, position } = setup();
    store.getState().select([child]);
    expect(press("c", { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(press("v", { metaKey: true }).defaultPrevented).toBe(true);
    const [copy] = store.getState().selection;
    expect(copy).not.toBe(child);
    expect(position(copy ?? "")).toEqual({ x: 26, y: 26 });
    expect(objectsMap(doc).size).toBe(3);
  });

  it("selects every object with Control A only when focus is on the canvas", () => {
    const { store, frame, child, press } = setup();
    expect(press("a", { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(store.getState().selection.sort()).toEqual([frame, child].sort());
    const outside = setup({ inCanvas: false });
    expect(outside.press("a", { metaKey: true }).defaultPrevented).toBe(false);
    expect(outside.store.getState().selection).toEqual([]);
  });

  it("keeps locked objects on Delete and says how many stayed", () => {
    const { ctx, doc, store, frame, child, press, position } = setup();
    const locked = createObject(
      doc,
      { type: "sticky", x: 500, y: 500, w: 50, h: 50, locked: true },
      { createdBy: USER },
    );
    store.getState().select([child, locked]);
    press("Delete");
    expect(position(child)).toBeNull();
    expect(position(locked)).toEqual({ x: 500, y: 500 });
    expect(store.getState().selection).toEqual([locked]);
    expect(ctx.announce).toHaveBeenCalledWith(
      "1 locked object was not deleted.",
    );
    expect(position(frame)).toEqual({ x: 0, y: 0 });
  });

  it("does not undo for a viewer", () => {
    const { child, press, position } = setup({ canEdit: false });
    expect(press("z", { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(position(child)).toEqual({ x: 10, y: 10 });
  });
});
