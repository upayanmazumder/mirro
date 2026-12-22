import {
  bounds,
  connectorPath,
  type BoardObject,
  type Point,
  type Rect,
  type ShapeType,
} from "@mirro/board-model";
import { toScreen, type Camera } from "./camera";
import type { Theme } from "./draw";
import { HANDLES, handlePoint } from "./resize";
import { NO_GUIDES, type Guides } from "./snapping";

type Preview =
  | { kind: "shape"; type: ShapeType; rect: Rect }
  | { kind: "line"; from: Point; to: Point };

/** Gesture feedback that is not part of the document. Gestures change it in place. */
export interface OverlayState {
  marquee: Rect | null;
  preview: Preview | null;
  guides: Guides;
}

export function emptyOverlay(): OverlayState {
  return { marquee: null, preview: null, guides: NO_GUIDES };
}

/** The handle box size in screen pixels. */
export const HANDLE_PIXELS = 8;

function screenRect(camera: Camera, rect: Rect): Rect {
  const start = toScreen(camera, rect);
  return { ...start, w: rect.w * camera.zoom, h: rect.h * camera.zoom };
}

function square(
  ctx: CanvasRenderingContext2D,
  point: Point,
  size: number,
): void {
  ctx.fillRect(point.x - size / 2, point.y - size / 2, size, size);
  ctx.strokeRect(point.x - size / 2, point.y - size / 2, size, size);
}

/** Only an unrotated single shape gets resize handles. A connector gets its two end handles. */
export function showsHandles(object: BoardObject): boolean {
  return object.type === "connector" || object.rotation % 360 === 0;
}

function paintSelection(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  selected: BoardObject[],
  resolve: (id: string) => BoardObject | undefined,
  theme: Theme,
): void {
  ctx.strokeStyle = theme.accent;
  ctx.fillStyle = theme.surface;
  ctx.lineWidth = 1.5;
  for (const object of selected) {
    const box = screenRect(camera, bounds(object));
    if (object.type !== "connector") ctx.strokeRect(box.x, box.y, box.w, box.h);
  }
  const [only] = selected;
  if (selected.length !== 1 || only === undefined || !showsHandles(only))
    return;
  if (only.type === "connector") {
    for (const end of connectorPath(only, resolve))
      square(ctx, toScreen(camera, end), HANDLE_PIXELS);
    return;
  }
  const box = screenRect(camera, only);
  for (const handle of HANDLES)
    square(ctx, handlePoint(box, handle), HANDLE_PIXELS);
}

function paintPreview(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  preview: Preview,
  theme: Theme,
): void {
  ctx.strokeStyle = theme.accent;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  if (preview.kind === "line") {
    const from = toScreen(camera, preview.from);
    const to = toScreen(camera, preview.to);
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
  } else {
    const box = screenRect(camera, preview.rect);
    if (preview.type === "ellipse")
      ctx.ellipse(
        box.x + box.w / 2,
        box.y + box.h / 2,
        box.w / 2,
        box.h / 2,
        0,
        0,
        Math.PI * 2,
      );
    else ctx.rect(box.x, box.y, box.w, box.h);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Paints selection, handles, the marquee, previews, and snap guides in screen pixels. */
export function paintOverlay(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  selected: BoardObject[],
  resolve: (id: string) => BoardObject | undefined,
  overlay: OverlayState,
  theme: Theme,
): void {
  const { width, height } = ctx.canvas;
  paintSelection(ctx, camera, selected, resolve, theme);
  if (overlay.preview !== null)
    paintPreview(ctx, camera, overlay.preview, theme);
  if (overlay.marquee !== null) {
    const box = screenRect(camera, overlay.marquee);
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = theme.accent;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.globalAlpha = 1;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
  }
  ctx.strokeStyle = theme.accent;
  ctx.beginPath();
  if (overlay.guides.x !== null) {
    const x = toScreen(camera, { x: overlay.guides.x, y: 0 }).x;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  if (overlay.guides.y !== null) {
    const y = toScreen(camera, { x: 0, y: overlay.guides.y }).y;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
}
