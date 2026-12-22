import {
  bounds,
  connectorPath,
  type BoardObject,
  type Point,
  type Rect,
  type ShapeType,
} from "@mirro/board-model";
import { toScreen, type Camera } from "./camera";
import { FONT_FAMILY, type Theme } from "./draw";
import { HANDLES, handlePoint } from "./resize";
import { NO_GUIDES, type Gap, type Guides } from "./snapping";

type Preview =
  | { kind: "shape"; type: ShapeType; rect: Rect }
  | { kind: "line"; from: Point; to: Point }
  | { kind: "path"; points: readonly Point[] };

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

/** Draws the stroke being drawn as a solid line, so it looks like the path it becomes. */
function paintStroke(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  points: readonly Point[],
  theme: Theme,
): void {
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 3 * camera.zoom;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  points.forEach((point, index) => {
    const screen = toScreen(camera, point);
    if (index === 0) ctx.moveTo(screen.x, screen.y);
    else ctx.lineTo(screen.x, screen.y);
  });
  ctx.stroke();
}

function paintPreview(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  preview: Preview,
  theme: Theme,
): void {
  if (preview.kind === "path") {
    paintStroke(ctx, camera, preview.points, theme);
    return;
  }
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

/** Half the length of the end ticks on an equal-space line, in screen pixels. */
const TICK = 4;
const LABEL_HEIGHT = 16;
const LABEL_PADDING = 5;
/** The room between an end tick and the label, in screen pixels. */
const LABEL_GAP = 2;

/** Paints one equal space: a line with end ticks and its length in canvas units in a pill. */
function paintGap(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  gap: Gap,
  theme: Theme,
): void {
  const along = gap.axis === "x";
  const start = toScreen(
    camera,
    along ? { x: gap.from, y: gap.at } : { x: gap.at, y: gap.from },
  );
  const end = toScreen(
    camera,
    along ? { x: gap.to, y: gap.at } : { x: gap.at, y: gap.to },
  );
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  for (const point of [start, end])
    if (along) {
      ctx.moveTo(point.x, point.y - TICK);
      ctx.lineTo(point.x, point.y + TICK);
    } else {
      ctx.moveTo(point.x - TICK, point.y);
      ctx.lineTo(point.x + TICK, point.y);
    }
  ctx.stroke();
  const label = String(Math.round(gap.distance));
  const width = ctx.measureText(label).width + LABEL_PADDING * 2;
  // The label sits beside the line, so a short space still shows its line and both ticks.
  const x = along
    ? (start.x + end.x) / 2 - width / 2
    : start.x + TICK + LABEL_GAP;
  const y = along
    ? start.y + TICK + LABEL_GAP
    : (start.y + end.y) / 2 - LABEL_HEIGHT / 2;
  ctx.fillStyle = theme.guide;
  ctx.beginPath();
  ctx.roundRect(x, y, width, LABEL_HEIGHT, LABEL_HEIGHT / 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(label, x + width / 2, y + LABEL_HEIGHT / 2);
}

/** Paints alignment lines across the screen and equal-space lines between boxes, 1 px wide. */
function paintGuides(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  guides: Guides,
  theme: Theme,
): void {
  const { width, height } = ctx.canvas;
  ctx.strokeStyle = theme.guide;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (guides.x !== null) {
    const x = toScreen(camera, { x: guides.x, y: 0 }).x;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  if (guides.y !== null) {
    const y = toScreen(camera, { x: 0, y: guides.y }).y;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  if (guides.gaps.length === 0) return;
  ctx.font = `700 11px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const gap of guides.gaps) paintGap(ctx, camera, gap, theme);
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
  paintGuides(ctx, camera, overlay.guides, theme);
}
