import { connectorPath, type Rect } from "@mirro/board-model";
import { paintConnector, paintPath, paintShape } from "../draw";
import type { ExportInput } from "./area";

/** The PNG has two pixels for each canvas unit, so it stays sharp on dense screens. */
const PNG_SCALE = 2;
/** Browsers refuse larger canvases, so a big board gets a smaller scale. */
export const MAX_PNG_SIDE = 16_384;

export function pngScale(area: Rect): number {
  return Math.min(PNG_SCALE, MAX_PNG_SIDE / Math.max(area.w, area.h, 1));
}

/** Paints the objects with the same functions as the board canvas. */
export function paintBoard(
  ctx: CanvasRenderingContext2D,
  input: ExportInput,
  scale: number,
): void {
  const { area, theme } = input;
  ctx.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale);
  ctx.fillStyle = theme.paper;
  ctx.fillRect(area.x, area.y, area.w, area.h);
  for (const object of input.objects) {
    if (object.type === "connector") {
      paintConnector(
        ctx,
        connectorPath(object, input.resolve),
        theme.ink,
        object.style.strokeWidth,
      );
      continue;
    }
    ctx.save();
    ctx.translate(object.x + object.w / 2, object.y + object.h / 2);
    ctx.rotate((object.rotation * Math.PI) / 180);
    ctx.translate(-object.w / 2, -object.h / 2);
    if (object.type === "path") paintPath(ctx, object, theme);
    else paintShape(ctx, object, theme, true);
    ctx.restore();
  }
}

export function exportPng(input: ExportInput): Promise<Blob> {
  const scale = pngScale(input.area);
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(MAX_PNG_SIDE, Math.ceil(input.area.w * scale));
  canvas.height = Math.min(MAX_PNG_SIDE, Math.ceil(input.area.h * scale));
  const ctx = canvas.getContext("2d");
  if (ctx === null) return Promise.reject(new Error("No 2D canvas context"));
  paintBoard(ctx, input, scale);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob === null
          ? reject(new Error("The canvas made no image"))
          : resolve(blob),
      "image/png",
    ),
  );
}
