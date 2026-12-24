import { createObject } from "@mirro/board-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { previewUploader, type PreviewCanvas } from "./previewUploader";

/** A 2D context that accepts every call. The tests check scheduling and encoding, not pixels. */
const context = new Proxy(
  {},
  {
    get: (_target, key) =>
      key === "measureText" ? () => ({ width: 10 }) : () => undefined,
    set: () => true,
  },
);

function fakeCanvas(encodesWebp: boolean) {
  const convertToBlob = vi.fn(({ type }: { type: string }) =>
    Promise.resolve(
      new Blob(["image"], {
        type: encodesWebp || type === "image/png" ? type : "image/png",
      }),
    ),
  );
  const canvas: PreviewCanvas = { getContext: () => context, convertToBlob };
  return { canvas, convertToBlob };
}

const sticky = { type: "sticky", x: 0, y: 0, w: 200, h: 200 } as const;

function start(doc: Y.Doc, canEdit: boolean, encodesWebp = true) {
  const upload = vi.fn<
    (boardId: string, blob: Blob, keepalive: boolean) => Promise<void>
  >(() => Promise.resolve());
  const { canvas, convertToBlob } = fakeCanvas(encodesWebp);
  const stop = previewUploader({ doc }, "board-1", {
    canEdit,
    upload,
    createCanvas: () => canvas,
  });
  return { upload, convertToBlob, stop };
}

describe("previewUploader", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("uploads after a local edit and not again without new edits", async () => {
    const doc = new Y.Doc();
    const { upload, stop } = start(doc, true);

    createObject(doc, sticky, { createdBy: "me" });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(upload).toHaveBeenCalledTimes(1);
    const [boardId, blob, keepalive] = upload.mock.calls[0] ?? [];
    expect(boardId).toBe("board-1");
    expect(blob?.type).toBe("image/webp");
    expect(keepalive).toBe(false);

    await vi.advanceTimersByTimeAsync(120_000);
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("uploads once after the board loads and ignores later remote edits", async () => {
    const doc = new Y.Doc();
    const { upload, stop } = start(doc, true);
    const remote = new Y.Doc();

    createObject(remote, sticky, { createdBy: "someone-else" });
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(upload).toHaveBeenCalledTimes(1);

    createObject(remote, sticky, { createdBy: "someone-else" });
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(upload).toHaveBeenCalledTimes(1);
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("does not upload when the board loads empty", async () => {
    const doc = new Y.Doc();
    const { upload, stop } = start(doc, true);
    const remote = new Y.Doc();
    remote.getMap("unrelated").set("key", "value");
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote));
    await vi.advanceTimersByTimeAsync(120_000);
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).not.toHaveBeenCalled();
  });

  it("waits a minute between uploads and sends the last edit when the page hides", async () => {
    const doc = new Y.Doc();
    const { upload, stop } = start(doc, true);
    createObject(doc, sticky, { createdBy: "me" });
    await vi.advanceTimersByTimeAsync(3_000);
    createObject(doc, sticky, { createdBy: "me" });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(upload).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("pagehide"));
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1]?.[2]).toBe(true);
    stop();
  });

  it("uploads a PNG when the browser cannot encode WebP", async () => {
    const doc = new Y.Doc();
    const { upload, convertToBlob, stop } = start(doc, true, false);
    createObject(doc, sticky, { createdBy: "me" });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(convertToBlob.mock.calls.map(([options]) => options.type)).toEqual([
      "image/webp",
      "image/png",
    ]);
    expect(upload.mock.calls[0]?.[1].type).toBe("image/png");
    stop();
  });

  it("never uploads for someone who cannot edit the board", async () => {
    const doc = new Y.Doc();
    const { upload, stop } = start(doc, false);
    createObject(doc, sticky, { createdBy: "me" });
    await vi.advanceTimersByTimeAsync(120_000);
    window.dispatchEvent(new Event("pagehide"));
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).not.toHaveBeenCalled();
  });
});
