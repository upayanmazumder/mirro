import {
  createObject,
  readObject,
  objectsMap,
  updateObject,
} from "@mirro/board-model";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { AppUndoStack, CAPTURE_TIMEOUT } from "./undo";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";
const input = { type: "rect" as const, x: 0, y: 0, w: 100, h: 50 };

function xOf(doc: Y.Doc, id: string): number | null {
  const map = objectsMap(doc).get(id);
  return map === undefined ? null : (readObject(map)?.x ?? null);
}

// Yjs reads the clock through a reference that fake timers cannot replace, so the tests wait.
const pause = () =>
  new Promise((resolve) => setTimeout(resolve, CAPTURE_TIMEOUT + 20));

async function setup(revert = vi.fn(() => Promise.resolve())) {
  const doc = new Y.Doc();
  const stack = new AppUndoStack(doc, revert);
  const disconnect = stack.connect();
  const id = createObject(doc, input, { createdBy: USER });
  await pause();
  return { doc, stack, disconnect, id, revert };
}

describe("AppUndoStack", () => {
  it("undoes and redoes local edits in order", async () => {
    const { doc, stack, id } = await setup();
    updateObject(doc, id, { x: 40 });
    await stack.undo();
    expect(xOf(doc, id)).toBe(0);
    await stack.undo();
    expect(xOf(doc, id)).toBeNull();
    stack.redo();
    expect(xOf(doc, id)).toBe(0);
    stack.redo();
    expect(xOf(doc, id)).toBe(40);
  });

  it("groups edits inside the capture timeout into one step", async () => {
    const { doc, stack, id } = await setup();
    updateObject(doc, id, { x: 10 });
    updateObject(doc, id, { x: 20 });
    await stack.undo();
    expect(xOf(doc, id)).toBe(0);
  });

  it("leaves edits from other origins alone", async () => {
    const { doc, stack, id } = await setup();
    updateObject(doc, id, { x: 70 }, { origin: "remote" });
    await stack.undo();
    expect(xOf(doc, id)).toBeNull();
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    expect(objectsMap(other).size).toBe(0);
  });

  it("reverts an AI entry and does not merge later edits below it", async () => {
    const { doc, stack, id, revert } = await setup();
    updateObject(doc, id, { x: 10 });
    stack.pushAi("job-1");
    updateObject(doc, id, { x: 20 });
    await stack.undo();
    expect(xOf(doc, id)).toBe(10);
    await stack.undo();
    expect(revert).toHaveBeenCalledExactlyOnceWith("job-1");
    stack.redo();
    expect(xOf(doc, id)).toBe(10);
    await stack.undo();
    expect(xOf(doc, id)).toBe(0);
  });

  it("keeps the AI entry when the revert fails", async () => {
    const revert = vi.fn(() => Promise.reject(new Error("conflict")));
    const { stack } = await setup(revert);
    stack.pushAi("job-2");
    await expect(stack.undo()).rejects.toThrow("conflict");
    await expect(stack.undo()).rejects.toThrow("conflict");
    expect(revert).toHaveBeenCalledTimes(2);
  });

  it("drops local steps that another person made empty", async () => {
    const { doc, stack, id, revert } = await setup();
    stack.pushAi("job-3");
    updateObject(doc, id, { x: 5 });
    objectsMap(doc).delete(id);
    await stack.undo();
    await stack.undo();
    expect(revert).toHaveBeenCalledExactlyOnceWith("job-3");
  });

  it("does nothing after disconnect", async () => {
    const { doc, stack, id, disconnect } = await setup();
    disconnect();
    await stack.undo();
    stack.pushAi("job-4");
    stack.redo();
    expect(xOf(doc, id)).toBe(0);
  });
});
