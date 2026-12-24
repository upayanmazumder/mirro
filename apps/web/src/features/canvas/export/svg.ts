import {
  connectorPath,
  type PathObject,
  type ShapeObject,
} from "@mirro/board-model";
import {
  arrowHead,
  clipsText,
  FONT_FAMILY,
  FRAME_DASH,
  placeText,
  shapePaint,
  STROKE_WIDTH,
} from "../draw";
import type { ExportInput } from "./area";

type Measure = (font: string, text: string) => number;

export interface SvgOptions {
  measure: Measure;
  /** @font-face rules that embed the font. Without them the file uses a system font. */
  fontCss?: string;
}

/** Canvas text starts at the top of the line. SVG text starts at the baseline, about 0.8 em lower. */
const BASELINE = 0.8;

const ANCHORS = { left: "start", center: "middle", right: "end" } as const;

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

function escapeXml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ENTITIES[char] ?? char);
}

function num(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** The outline of a shape as a clip path, so its text never leaves the shape. */
function clipPath(object: ShapeObject, id: string): string {
  const shape =
    object.type === "ellipse"
      ? `<ellipse cx="${num(object.w / 2)}" cy="${num(object.h / 2)}" rx="${num(object.w / 2)}" ry="${num(object.h / 2)}"/>`
      : `<rect width="${num(object.w)}" height="${num(object.h)}"${object.type === "sticky" ? ` rx="4"` : ""}/>`;
  return `<clipPath id="${id}">${shape}</clipPath>`;
}

function outline(object: ShapeObject, paint: ReturnType<typeof shapePaint>) {
  if (paint.fill === null && paint.stroke === null) return "";
  const stroke =
    paint.stroke === null
      ? ""
      : ` stroke="${escapeXml(paint.stroke)}" stroke-width="${num(paint.width)}"${paint.dashed ? ` stroke-dasharray="${FRAME_DASH.join(" ")}"` : ""}`;
  const style = `fill="${escapeXml(paint.fill ?? "none")}"${stroke}`;
  if (object.type === "ellipse")
    return `<ellipse cx="${num(object.w / 2)}" cy="${num(object.h / 2)}" rx="${num(object.w / 2)}" ry="${num(object.h / 2)}" ${style}/>`;
  const corner = object.type === "sticky" ? ` rx="4"` : "";
  return `<rect width="${num(object.w)}" height="${num(object.h)}"${corner} ${style}/>`;
}

function text(
  object: ShapeObject,
  ink: string,
  measure: Measure,
  clipId: string,
): string {
  const placed = placeText(object, measure);
  const lines = placed.lines
    .filter((line) => line.text !== "")
    .map(
      (line) =>
        `<tspan x="${num(placed.x)}" y="${num(line.top + placed.size * BASELINE)}">${escapeXml(line.text)}</tspan>`,
    );
  if (lines.length === 0) return "";
  const label = `<text xml:space="preserve" font-family="${escapeXml(FONT_FAMILY)}" font-size="${placed.size}" font-weight="${placed.weight}" text-anchor="${ANCHORS[placed.align]}" fill="${escapeXml(ink)}">${lines.join("")}</text>`;
  return clipsText(object)
    ? `${clipPath(object, clipId)}<g clip-path="url(#${clipId})">${label}</g>`
    : label;
}

function shape(
  object: ShapeObject | PathObject,
  input: ExportInput,
  measure: Measure,
  index: number,
): string {
  const rotate =
    object.rotation === 0
      ? ""
      : ` rotate(${num(object.rotation)} ${num(object.w / 2)} ${num(object.h / 2)})`;
  const transform = `translate(${num(object.x)} ${num(object.y)})${rotate}`;
  if (object.type === "path")
    return `<g transform="${transform}">${pathSvg(object, input.theme.ink)}</g>`;
  const paint = shapePaint(object, input.theme);
  return `<g transform="${transform}">${outline(object, paint)}${text(object, paint.ink, measure, `text-clip-${index}`)}</g>`;
}

function pathSvg(object: PathObject, ink: string): string {
  const { points } = object;
  let data = `M${num(points[0] ?? 0)} ${num(points[1] ?? 0)}`;
  for (let i = 2; i + 3 < points.length; i += 2) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    data += `Q${num(x)} ${num(y)} ${num((x + (points[i + 2] ?? x)) / 2)} ${num((y + (points[i + 3] ?? y)) / 2)}`;
  }
  data += `L${num(points.at(-2) ?? 0)} ${num(points.at(-1) ?? 0)}`;
  return `<path d="${data}" fill="none" stroke="${escapeXml(object.style.stroke ?? ink)}" stroke-width="${num(object.style.strokeWidth ?? 3)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/** Writes the objects as an SVG document. Text lines become tspans, so the text stays selectable. */
export function exportSvg(input: ExportInput, options: SvgOptions): string {
  const { area, theme } = input;
  const ink = escapeXml(theme.ink);
  const body = input.objects.map((object, index) => {
    if (object.type !== "connector")
      return shape(object, input, options.measure, index);
    const path = connectorPath(object, input.resolve);
    const [from, to] = path;
    const head = arrowHead(path)
      .map((point) => `${num(point.x)},${num(point.y)}`)
      .join(" ");
    return `<path d="M${num(from.x)} ${num(from.y)}L${num(to.x)} ${num(to.y)}" stroke="${ink}" stroke-width="${num(object.style.strokeWidth ?? STROKE_WIDTH)}" fill="none"/><polygon points="${head}" fill="${ink}"/>`;
  });
  const style =
    options.fontCss === undefined
      ? ""
      : `<style><![CDATA[${options.fontCss}]]></style>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${num(area.w)}" height="${num(area.h)}" viewBox="${num(area.x)} ${num(area.y)} ${num(area.w)} ${num(area.h)}">${style}<rect x="${num(area.x)}" y="${num(area.y)}" width="${num(area.w)}" height="${num(area.h)}" fill="${escapeXml(theme.paper)}"/>${body.join("")}</svg>`;
}
