import type { Rect } from "@mirro/board-model";

/** jsPDF refuses pages wider or taller than 14,400 points. */
const MAX_PDF_SIDE = 14_400;

/** Converts an export SVG to a one-page PDF. jsPDF and svg2pdf.js load only on the first PDF export. */
export async function exportPdf(svg: string, area: Rect): Promise<Blob> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([
    import("jspdf"),
    import("svg2pdf.js"),
  ]);
  const scale = Math.min(1, MAX_PDF_SIDE / Math.max(area.w, area.h, 1));
  const width = area.w * scale;
  const height = area.h * scale;
  const pdf = new jsPDF({
    orientation: width > height ? "landscape" : "portrait",
    unit: "pt",
    format: [width, height],
  });
  const element = new DOMParser().parseFromString(svg, "image/svg+xml")
    .documentElement as unknown as SVGSVGElement;
  // svg2pdf.js reads computed styles, which exist only for elements in the document.
  // It also skips elements whose computed visibility is hidden, and children inherit that value.
  // So the SVG stays visible but sits off screen.
  element.style.position = "absolute";
  element.style.left = "-100000px";
  element.style.top = "0";
  element.setAttribute("aria-hidden", "true");
  document.body.append(element);
  try {
    await svg2pdf(element, pdf, { x: 0, y: 0, width, height });
  } finally {
    element.remove();
  }
  return pdf.output("blob");
}
