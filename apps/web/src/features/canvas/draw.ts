import type {
  PathObject,
  Point,
  ShapeObject,
  TextAlign,
} from "@mirro/board-model";

/** Colors from the app theme. Object fills stay the same in light and dark mode. */
export interface Theme {
  ink: string;
  /** The board background. */
  paper: string;
  /** Cards on the board, such as selection handles. */
  surface: string;
  accent: string;
  /** Frame borders. */
  line: string;
  /** The dot grid behind the objects. */
  dot: string;
  /** Snap guides and the equal-space lines. */
  guide: string;
}

/** Reads the theme colors that apply to the element, so a canvas matches the page. */
export function readTheme(element: HTMLElement): Theme {
  const style = getComputedStyle(element);
  const color = (name: string, fallback: string) =>
    style.getPropertyValue(`--color-${name}`).trim() || fallback;
  return {
    ink: color("ink", "#1f1b16"),
    paper: color("paper", "#f6f3ec"),
    surface: color("surface", "#fffdf8"),
    accent: color("accent", "#c93a1e"),
    line: color("line", "#e4ded2"),
    dot: color("dot", "#d9d2c4"),
    guide: color("guide", "#e5487d"),
  };
}

export const FONT_FAMILY = '"Atkinson Hyperlegible Next Variable", sans-serif';
export const LINE_HEIGHT = 1.3;

const FILLS: Record<ShapeObject["type"], string | null> = {
  sticky: "#FFE38A",
  rect: "#FFFFFF",
  ellipse: "#FFFFFF",
  text: null,
  frame: null,
};

/** The fill that a shape shows, as an uppercase hex string, or null for shapes without one. */
export function fillOf(object: ShapeObject): string | null {
  return object.style.fill ?? FILLS[object.type];
}

const SHAPE_INK = "#1f1b16";
/** Author initials on a sticky. Sticky fills are light in every theme, so the color is fixed. */
const STICKY_MUTED = "#5e574d";
/** The soft shadow under a sticky, so it reads as paper above the board. */
const STICKY_SHADOW = "rgba(31, 27, 22, 0.12)";
/** Room around a sticky for its shadow, in canvas units. */
export const STICKY_SHADOW_PAD = 10;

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

/** Splits a word wider than the width at character boundaries. The last piece stays open for more words. */
function breakWord(
  measure: (text: string) => number,
  word: string,
  width: number,
): string[] {
  const pieces: string[] = [];
  let piece = "";
  for (const char of word) {
    if (piece !== "" && measure(piece + char) > width) {
      pieces.push(piece);
      piece = char;
    } else piece += char;
  }
  pieces.push(piece);
  return pieces;
}

/** Breaks text into lines that fit the width. A word longer than the width breaks at character boundaries. */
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
      if (measure(next) <= width) {
        line = next;
        continue;
      }
      if (line !== "") lines.push(line);
      if (measure(word) <= width) line = word;
      else {
        const pieces = breakWord(measure, word, width);
        line = pieces.pop() ?? "";
        lines.push(...pieces);
      }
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

/** Space around ellipse text, inside its inscribed rectangle, in canvas units. */
const ELLIPSE_TEXT_INSET = 6;

/** The box that holds a shape's text. An ellipse uses its inscribed rectangle, so text stays inside the curve. */
function textArea(
  object: ShapeObject,
  padding: number,
): { x: number; y: number; w: number; h: number } {
  if (object.type === "ellipse") {
    const w = Math.max(1, object.w * Math.SQRT1_2 - ELLIPSE_TEXT_INSET * 2);
    const h = Math.max(1, object.h * Math.SQRT1_2 - ELLIPSE_TEXT_INSET * 2);
    return { x: (object.w - w) / 2, y: (object.h - h) / 2, w, h };
  }
  return {
    x: padding,
    y: padding,
    w: Math.max(1, object.w - padding * 2),
    h: Math.max(1, object.h - padding * 2),
  };
}

/** Shapes whose text must not leave their outline. Free text and frames have no fill to hold it. */
export function clipsText(object: ShapeObject): boolean {
  return (
    object.type === "rect" ||
    object.type === "ellipse" ||
    object.type === "sticky"
  );
}

interface PlacedText {
  font: string;
  weight: number;
  size: number;
  align: TextAlign;
  x: number;
  /** The top edge of each line, in shape units. */
  lines: { text: string; top: number }[];
}

/** Places the wrapped lines of a shape's text, so the canvas and the exports agree. */
export function placeText(
  object: ShapeObject,
  measure: (font: string, text: string) => number,
): PlacedText {
  const layout = textLayout(object);
  const weight = object.type === "frame" ? 600 : 400;
  const font = `${weight === 600 ? "600 " : ""}${layout.size}px ${FONT_FAMILY}`;
  const area = textArea(object, layout.padding);
  const lines = wrapLines((text) => measure(font, text), object.text, area.w);
  const lineHeight = layout.size * LINE_HEIGHT;
  const top = layout.middle
    ? Math.max(area.y, (object.h - lines.length * lineHeight) / 2)
    : area.y;
  const x =
    layout.align === "left"
      ? area.x
      : layout.align === "right"
        ? area.x + area.w
        : object.w / 2;
  return {
    font,
    weight,
    size: layout.size,
    align: layout.align,
    x,
    lines: lines.map((text, index) => ({
      text,
      top: top + index * lineHeight,
    })),
  };
}

function paintText(
  ctx: CanvasRenderingContext2D,
  object: ShapeObject,
  ink: string,
): void {
  const placed = placeText(object, (font, text) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  });
  ctx.save();
  if (clipsText(object)) {
    outline(ctx, object);
    ctx.clip();
  }
  ctx.font = placed.font;
  ctx.fillStyle = ink;
  ctx.textBaseline = "top";
  ctx.textAlign = placed.align;
  for (const line of placed.lines) ctx.fillText(line.text, placed.x, line.top);
  ctx.restore();
}

export const STROKE_WIDTH = 2;
export const FRAME_DASH = [6, 4];

interface ShapePaint {
  fill: string | null;
  stroke: string | null;
  width: number;
  dashed: boolean;
  ink: string;
}

/** Returns the colors of a shape. The canvas and the exports both use it, so they match. */
export function shapePaint(object: ShapeObject, theme: Theme): ShapePaint {
  const fill = fillOf(object);
  const stroke =
    object.type === "frame"
      ? (object.style.stroke ?? theme.line)
      : object.type === "rect" || object.type === "ellipse"
        ? (object.style.stroke ?? SHAPE_INK)
        : null;
  return {
    fill,
    stroke,
    width: object.style.strokeWidth ?? STROKE_WIDTH,
    dashed: object.type === "frame",
    ink: fill === null ? theme.ink : SHAPE_INK,
  };
}

/** A darker line along the bottom of a sticky, like the glued edge of a paper note. */
function stickyEdge(ctx: CanvasRenderingContext2D, object: ShapeObject): void {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, object.w, object.h, 4);
  ctx.clip();
  ctx.fillStyle = STICKY_SHADOW;
  ctx.fillRect(0, object.h - 1, object.w, 1);
  ctx.restore();
}

/**
 * Paints a shape at the origin of the context, in canvas units.
 * With `shadow`, a sticky casts a soft shadow, so the caller leaves STICKY_SHADOW_PAD of room around it.
 */
export function paintShape(
  ctx: CanvasRenderingContext2D,
  object: ShapeObject,
  theme: Theme,
  showText: boolean,
  shadow = false,
): void {
  const paint = shapePaint(object, theme);
  outline(ctx, object);
  if (paint.fill !== null) {
    ctx.save();
    if (shadow && object.type === "sticky") {
      ctx.shadowColor = STICKY_SHADOW;
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
    }
    ctx.fillStyle = paint.fill;
    ctx.fill();
    ctx.restore();
  }
  if (object.type === "sticky") stickyEdge(ctx, object);
  if (paint.stroke !== null) {
    ctx.setLineDash(paint.dashed ? FRAME_DASH : []);
    ctx.strokeStyle = paint.stroke;
    ctx.lineWidth = paint.width;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (showText) paintText(ctx, object, paint.ink);
}

/** Stickies smaller than this show no author initials, so the text keeps its room. */
const INITIALS_MIN = { w: 120, h: 80 };

/** Paints the author's initials in the bottom right corner of a sticky at the context origin. */
export function paintInitials(
  ctx: CanvasRenderingContext2D,
  object: ShapeObject,
  initials: string,
): void {
  if (
    object.type !== "sticky" ||
    object.w < INITIALS_MIN.w ||
    object.h < INITIALS_MIN.h
  )
    return;
  ctx.font = `11px ${FONT_FAMILY}`;
  ctx.fillStyle = STICKY_MUTED;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillText(initials, object.w - 8, object.h - 6);
}

/** The vote badge never gets smaller than this on screen, in px, so it stays readable when zoomed out. */
const BADGE_SCREEN_RADIUS = 9;
const BADGE_RADIUS = 11;

/** Paints the number of votes in the top right corner of a sticky at the context origin. */
export function paintVoteBadge(
  ctx: CanvasRenderingContext2D,
  object: ShapeObject,
  votes: number,
  theme: Theme,
  zoom: number,
): void {
  if (object.type !== "sticky") return;
  const radius = Math.max(BADGE_RADIUS, BADGE_SCREEN_RADIUS / zoom);
  ctx.save();
  ctx.beginPath();
  ctx.arc(object.w - 4, 4, radius, 0, Math.PI * 2);
  ctx.fillStyle = theme.accent;
  ctx.fill();
  ctx.lineWidth = radius / 6;
  ctx.strokeStyle = theme.surface;
  ctx.stroke();
  ctx.font = `bold ${radius * 1.1}px ${FONT_FAMILY}`;
  ctx.fillStyle = theme.paper;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(votes), object.w - 4, 4 + radius * 0.05);
  ctx.restore();
}

/** Paints a pen path at the context origin with midpoint smoothing. */
export function paintPath(
  ctx: CanvasRenderingContext2D,
  object: PathObject,
  theme: Theme,
): void {
  const { points } = object;
  const firstX = points[0];
  const firstY = points[1];
  if (firstX === undefined || firstY === undefined) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(firstX, firstY);
  for (let i = 2; i + 3 < points.length; i += 2) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    ctx.quadraticCurveTo(
      x,
      y,
      (x + (points[i + 2] ?? x)) / 2,
      (y + (points[i + 3] ?? y)) / 2,
    );
  }
  ctx.lineTo(points.at(-2) ?? firstX, points.at(-1) ?? firstY);
  ctx.strokeStyle = object.style.stroke ?? theme.ink;
  ctx.lineWidth = object.style.strokeWidth ?? 3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
}

/** Returns the three corners of the arrowhead at the end of a connector. */
export function arrowHead([from, to]: [Point, Point]): [Point, Point, Point] {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const head = 12;
  return [
    to,
    {
      x: to.x - head * Math.cos(angle - 0.4),
      y: to.y - head * Math.sin(angle - 0.4),
    },
    {
      x: to.x - head * Math.cos(angle + 0.4),
      y: to.y - head * Math.sin(angle + 0.4),
    },
  ];
}

/** Paints a connector from its start to its end with an arrowhead at the end. */
export function paintConnector(
  ctx: CanvasRenderingContext2D,
  path: [Point, Point],
  color: string,
  width = STROKE_WIDTH,
): void {
  const [from, to] = path;
  const [tip, left, right] = arrowHead(path);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(left.x, left.y);
  ctx.lineTo(right.x, right.y);
  ctx.closePath();
  ctx.fill();
}
