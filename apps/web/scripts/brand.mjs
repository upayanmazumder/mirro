// Exports the brand rasters in public/ from the SVG masters in design/brand/.
// Needs resvg and magick on the PATH. Run it with `make brand`.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { requireTools, run } from "./lib/tools.mjs";

const PAPER = "#F6F3EC";
const brand = resolve(import.meta.dirname, "../../../design/brand");
const out = resolve(import.meta.dirname, "../public");

requireTools(["resvg", "magick"]);
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "mirro-brand-"));

function png(source, width, target) {
  run("resvg", ["-w", String(width), join(brand, source), target]);
}

try {
  // Browsers that read SVG icons take the vector master as is.
  copyFileSync(join(brand, "logo-mark.svg"), join(out, "favicon.svg"));

  // The 16 px size uses the single-ink mark because the colored one blurs at that size.
  png("logo-mark-mono.svg", 16, join(work, "16.png"));
  png("logo-mark.svg", 32, join(work, "32.png"));
  png("logo-mark.svg", 48, join(work, "48.png"));
  run("magick", [
    join(work, "16.png"),
    join(work, "32.png"),
    join(work, "48.png"),
    join(out, "favicon.ico"),
  ]);

  // iOS fills transparent pixels with black, so the touch icon is opaque.
  png("logo-mark.svg", 180, join(work, "touch.png"));
  run("magick", [
    join(work, "touch.png"),
    "-background",
    PAPER,
    "-alpha",
    "remove",
    "-alpha",
    "off",
    "-strip",
    // Keep truecolor. A palette PNG is smaller but some icon pipelines reject it.
    "-define",
    "png:color-type=2",
    join(out, "apple-touch-icon.png"),
  ]);

  png("logo-mark.svg", 192, join(out, "icon-192.png"));
  png("logo-mark.svg", 512, join(out, "icon-512.png"));
  png("logo-maskable.svg", 512, join(out, "icon-maskable-512.png"));

  // Crawlers take the small JPEG first. Some reject JPEG, so the lossless PNG stays beside it.
  png("og.svg", 1200, join(out, "og-image.png"));
  run("magick", [
    join(out, "og-image.png"),
    "-strip",
    "-colorspace",
    "sRGB",
    "-interlace",
    "Plane",
    "-quality",
    "85",
    join(out, "og-image.jpg"),
  ]);
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log("Brand rasters written to apps/web/public.");
