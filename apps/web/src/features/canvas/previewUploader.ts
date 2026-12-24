import { readObjects } from "@mirro/board-model";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type * as Y from "yjs";
import { uploadBoardPreview } from "../../api/client";
import type { Board } from "../../api/gen";
import {
  getBoardQueryKey,
  listBoardsInfiniteQueryKey,
} from "../../api/gen/@tanstack/react-query.gen";
import { EXPORT_THEME, exportArea, fitToRatio } from "./export/area";
import { paintBoard } from "./export/png";
import { drawOrder } from "./scene";
import type { CanvasSession } from "./session";

const PREVIEW_WIDTH = 480;
const PREVIEW_HEIGHT = 300;
/** The first upload waits briefly, so a burst of first edits makes one image. */
const FIRST_DELAY_MS = 3_000;
const INTERVAL_MS = 60_000;
/** The API refuses larger previews. */
const MAX_PREVIEW_BYTES = 262_144;
/**
 * The card paints the theme's paper and dots, so the picture has no paper of its own.
 * Ink and lines use a mid-tone that reads on both light and dark paper.
 * A transparent fill leaves the canvas clear, and WebP and PNG both keep that.
 */
const PREVIEW_THEME = {
  ...EXPORT_THEME,
  paper: "transparent",
  ink: "#8a8070",
  line: "#8a8070",
};

/** The part of OffscreenCanvas that the preview needs. Tests pass a fake. */
export interface PreviewCanvas {
  getContext(type: "2d"): unknown;
  convertToBlob(options: { type: string; quality?: number }): Promise<Blob>;
}

type Upload = (boardId: string, blob: Blob, keepalive: boolean) => unknown;

interface PreviewOptions {
  /** Only people who can edit the board may replace its preview. */
  canEdit: boolean;
  upload?: Upload;
  createCanvas?: () => PreviewCanvas;
  onUploaded?: () => void;
}

/** Safari cannot encode WebP and returns a PNG instead, so any other result becomes an explicit PNG. */
async function encodePreview(canvas: PreviewCanvas): Promise<Blob> {
  const webp = await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
  return webp.type === "image/webp"
    ? webp
    : canvas.convertToBlob({ type: "image/png" });
}

/** Paints every object of the board, fitted into the preview. */
function renderPreview(doc: Y.Doc, canvas: PreviewCanvas): Promise<Blob> {
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
  if (ctx === null) return Promise.reject(new Error("No 2D canvas context"));
  const objects = readObjects(doc).sort(drawOrder);
  const byId = new Map(objects.map((object) => [object.id, object]));
  const resolve = (id: string) => byId.get(id);
  const area = exportArea(objects, resolve);
  if (area === null) {
    ctx.clearRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
  } else {
    const fitted = fitToRatio(area, PREVIEW_WIDTH / PREVIEW_HEIGHT);
    paintBoard(
      ctx,
      { objects, resolve, area: fitted, theme: PREVIEW_THEME },
      PREVIEW_WIDTH / fitted.w,
    );
  }
  return encodePreview(canvas);
}

/**
 * Uploads a picture of the board for its card on the workspace page.
 * It waits for a local edit, then uploads at most once a minute, and once more when the page hides or the board closes.
 * Remote edits do not count, so only the people who changed a board upload its preview.
 * An editor also uploads once after the board loads, so old previews on light paper get replaced.
 * It returns a function that stops it.
 */
export function previewUploader(
  session: Pick<CanvasSession, "doc">,
  boardId: string,
  {
    canEdit,
    upload = uploadBoardPreview,
    createCanvas = () => new OffscreenCanvas(PREVIEW_WIDTH, PREVIEW_HEIGHT),
    onUploaded,
  }: PreviewOptions,
): () => void {
  if (!canEdit) return () => undefined;
  const { doc } = session;
  let dirty = false;
  let uploaded = false;
  let refreshed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const send = (keepalive: boolean) => {
    if (!dirty) return;
    dirty = false;
    uploaded = true;
    renderPreview(doc, createCanvas())
      .then(async (blob) => {
        if (blob.size > MAX_PREVIEW_BYTES) return;
        await upload(boardId, blob, keepalive);
        onUploaded?.();
      })
      // The preview is a convenience, so a failure shows no message. The next edit tries again.
      .catch(() => {
        dirty = true;
      });
  };

  const onUpdate = (
    _update: Uint8Array,
    _origin: unknown,
    _doc: Y.Doc,
    transaction: Y.Transaction,
  ) => {
    if (!transaction.local) {
      // The first remote update is the board loading. Later ones are other people's edits.
      if (refreshed) return;
      refreshed = true;
      if (readObjects(doc).length === 0) return;
    }
    dirty = true;
    timer ??= setTimeout(
      () => {
        timer = undefined;
        send(false);
      },
      uploaded ? INTERVAL_MS : FIRST_DELAY_MS,
    );
  };
  // The browser may end the page before a normal request finishes, so this upload uses keepalive.
  const onPageHide = () => send(true);

  doc.on("update", onUpdate);
  window.addEventListener("pagehide", onPageHide);
  return () => {
    doc.off("update", onUpdate);
    window.removeEventListener("pagehide", onPageHide);
    clearTimeout(timer);
    send(false);
  };
}

/** Runs the preview uploader for the open board and refreshes the board cards after each upload. */
export function usePreviewUploader(session: CanvasSession, board: Board) {
  const queryClient = useQueryClient();
  const { id, workspace_id: workspaceId } = board;
  const canEdit = board.capabilities.includes("board.edit");
  useEffect(
    () =>
      previewUploader(session, id, {
        canEdit,
        onUploaded: () => {
          void queryClient.invalidateQueries({
            queryKey: getBoardQueryKey({ path: { board_id: id } }),
          });
          void queryClient.invalidateQueries({
            queryKey: listBoardsInfiniteQueryKey({
              path: { workspace_id: workspaceId },
            }),
          });
        },
      }),
    [session, id, workspaceId, canEdit, queryClient],
  );
}
