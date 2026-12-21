import { FONT_FAMILY } from "../draw";
import { drawOrder, type Scene } from "../scene";
import { EXPORT_THEME, exportArea, type ExportInput } from "./area";
import { fontFaceCss } from "./font";
import { exportPdf } from "./pdf";
import { exportPng } from "./png";
import { exportSvg } from "./svg";

export type ExportFormat = "png" | "svg" | "pdf";

/** The first family in FONT_FAMILY. The embedded @font-face rules define it in the SVG. */
const EMBEDDED_FAMILY = "Atkinson Hyperlegible Next Variable";

/** Makes a file name from the board name. Characters that file systems refuse become dashes. */
export function fileName(name: string, format: ExportFormat): string {
  const stem = name
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${stem === "" ? "board" : stem}.${format}`;
}

function measurer(): (font: string, text: string) => number {
  const ctx = document.createElement("canvas").getContext("2d");
  return (font, text) => {
    if (ctx === null) return text.length * 8;
    ctx.font = font;
    return ctx.measureText(text).width;
  };
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads the URL after the click event, so it stays valid until the next task.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function render(input: ExportInput, format: ExportFormat): Promise<Blob> {
  if (format === "png") return exportPng(input);
  const measure = measurer();
  if (format === "pdf")
    return exportPdf(exportSvg(input, { measure }), input.area);
  const text = input.objects
    .map((object) => (object.type === "connector" ? "" : object.text))
    .join("");
  const fontCss = await fontFaceCss(EMBEDDED_FAMILY, text);
  const svg = exportSvg(input, { measure, fontCss });
  return new Blob([svg], { type: "image/svg+xml" });
}

/** Exports the whole board and saves the file. It returns false for an empty board. */
export async function exportBoard(
  scene: Scene,
  format: ExportFormat,
  name: string,
): Promise<boolean> {
  const objects = scene.all().sort(drawOrder);
  const area = exportArea(objects, scene.get);
  if (area === null) return false;
  await document.fonts.load(`16px ${FONT_FAMILY}`);
  const blob = await render(
    { objects, resolve: scene.get, area, theme: EXPORT_THEME },
    format,
  );
  download(blob, fileName(name, format));
  return true;
}
