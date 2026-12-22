import type { BoardObject } from "@mirro/board-model";
import { paintShape, shapePaint, type Theme } from "../canvas/draw";

/** The board grid spacing, in canvas units. */
const DOT_GAP = 24;

interface SampleView {
  /** CSS pixels for each canvas unit. */
  scale: number;
  /** Device pixels for each CSS pixel. */
  dpr: number;
  size: { w: number; h: number };
  /** The opacity of the group frames while they fade in. */
  frameAlpha: number;
}

/** Paints the sample board: the dot grid, then the objects back to front, as the real board shows them. */
export function paintSample(
  ctx: CanvasRenderingContext2D,
  objects: readonly BoardObject[],
  theme: Theme,
  view: SampleView,
): void {
  const { scale, dpr, size } = view;
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  ctx.fillStyle = theme.paper;
  ctx.fillRect(0, 0, size.w, size.h);
  ctx.fillStyle = theme.dot;
  const radius = 1.2 / scale;
  for (let x = DOT_GAP; x < size.w; x += DOT_GAP)
    for (let y = DOT_GAP; y < size.h; y += DOT_GAP) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  for (const object of objects) {
    if (object.type === "connector" || object.type === "path") continue;
    ctx.save();
    ctx.translate(object.x, object.y);
    if (object.type === "frame") ctx.globalAlpha = view.frameAlpha;
    if (object.type === "sticky") {
      // A soft shadow lifts the paper off the board.
      ctx.save();
      ctx.shadowColor = "rgba(31, 27, 22, 0.14)";
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = shapePaint(object, theme).fill ?? theme.surface;
      ctx.fillRect(0, 0, object.w, object.h);
      ctx.restore();
    }
    paintShape(ctx, object, theme, true);
    ctx.restore();
  }
}
