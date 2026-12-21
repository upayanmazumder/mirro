import type { Point, ShapeObject, TextAlign } from "@mirro/board-model";

/** Colors from the app theme. Object fills stay the same in light and dark mode. */
export interface Theme {
  ink: string;
  paper: string;
  accent: string;
  grid: string;
}

export const FONT_FAMILY = '"Atkinson Hyperlegible Next Variable", sans-serif';
export const LINE_HEIGHT = 1.3;

const FILLS: Record<ShapeObject["type"], string | null> = {
  sticky: "#ffe48a",
  rect: "#ffffff",
  ellipse: "#ffffff",
  text: null,
  frame: null,
};

const SHAPE_INK = "#17212b";

interface TextLayout {
  size: number;
  padding: number;
  align: TextAlign;
  middle: boolean;
}

export function textLayout(object: ShapeObject): TextLayout {
  const text = object.type === "text";
  return {
    size: object.style.fontSize ?? (object.type === "frame" ? 14 : 16),
    padding: text ? 0 : object.type === "frame" ? 8 : 12,
    align:
      object.style.align ??
      (text || object.type === "frame" ? "left" : "center"),
    middle: object.type === "rect" || object.type === "ellipse",
  };
}

/** Breaks text into lines that fit the width. A word longer than the width keeps its own line. */
export function wrapLines(
  measure: (text: string) => number,
  text: string,
  width: number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const next = line === "" ? word : `${line} ${word}`;
      if (line !== "" && measure(next) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

function outline(ctx: CanvasRenderingContext2D, object: ShapeObject): void {
  ctx.beginPath();
  if (object.type === "ellipse")
    ctx.ellipse(
      object.w / 2,
      object.h / 2,
      object.w / 2,
      object.h / 2,
      0,
      0,
      Math.PI * 2,
    );
  else if (object.type === "sticky") ctx.roundRect(0, 0, object.w, object.h, 4);
  else ctx.rect(0, 0, object.w, object.h);
}

function paintText(
  ctx: CanvasRenderingContext2D,
  object: ShapeObject,
  ink: string,
): void {
  const layout = textLayout(object);
  const width = Math.max(1, object.w - layout.padding * 2);
  ctx.font = `${object.type === "frame" ? "600 " : ""}${layout.size}px ${FONT_FAMILY}`;
  ctx.fillStyle = ink;
  ctx.textBaseline = "top";
  ctx.textAlign = layout.align;
  const lines = wrapLines(
    (text) => ctx.measureText(text).width,
    object.text,
    width,
  );
  const lineHeight = layout.size * LINE_HEIGHT;
  const top = layout.middle
    ? Math.max(layout.padding, (object.h - lines.length * lineHeight) / 2)
    : layout.padding;
  const x =
    layout.align === "left"
      ? layout.padding
      : layout.align === "right"
        ? object.w - layout.padding
        : object.w / 2;
  lines.forEach((line, index) =>
    ctx.fillText(line, x, top + index * lineHeight),
  );
}

/** Paints a shape at the origin of the context, in canvas units. */
export function paintShape(
  ctx: CanvasRenderingContext2D,
  object: ShapeObject,
  theme: Theme,
  showText: boolean,
): void {
  const fill = object.style.fill ?? FILLS[object.type];
  const onFill = fill === null ? theme.ink : SHAPE_INK;
  outline(ctx, object);
  if (fill !== null) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (object.type === "frame") {
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = object.style.stroke ?? theme.grid;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (object.type === "rect" || object.type === "ellipse") {
    ctx.strokeStyle = object.style.stroke ?? SHAPE_INK;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (showText) paintText(ctx, object, onFill);
}

/** Paints a connector from its start to its end with an arrowhead at the end. */
export function paintConnector(
  ctx: CanvasRenderingContext2D,
  [from, to]: [Point, Point],
  color: string,
): void {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const head = 12;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - head * Math.cos(angle - 0.4),
    to.y - head * Math.sin(angle - 0.4),
  );
  ctx.lineTo(
    to.x - head * Math.cos(angle + 0.4),
    to.y - head * Math.sin(angle + 0.4),
  );
  ctx.closePath();
  ctx.fill();
}
