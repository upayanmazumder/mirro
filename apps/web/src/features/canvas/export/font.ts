import latinExtUrl from "@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2?url";
import latinUrl from "@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2?url";

/** The Latin Extended ranges from the fontsource stylesheet. The Latin file covers the rest. */
const LATIN_EXT: readonly [number, number][] = [
  [0x100, 0x2ba],
  [0x2bd, 0x2c5],
  [0x2c7, 0x2cc],
  [0x2ce, 0x2d7],
  [0x2dd, 0x2ff],
  [0x1d00, 0x1dbf],
  [0x1e00, 0x1e9f],
  [0x1ef2, 0x1eff],
  [0x20a0, 0x20ab],
  [0x20ad, 0x20c0],
  [0x2113, 0x2113],
  [0x2c60, 0x2c7f],
  [0xa720, 0xa7ff],
];

const hex = (value: number) =>
  value.toString(16).toUpperCase().padStart(4, "0");

const LATIN_EXT_RANGE = LATIN_EXT.map(([start, end]) =>
  start === end ? `U+${hex(start)}` : `U+${hex(start)}-${hex(end)}`,
).join(",");

function inLatinExt(code: number): boolean {
  return LATIN_EXT.some(([start, end]) => code >= start && code <= end);
}

/** Picks the font subset files that the text needs. A board with no text needs none. */
export function fontSubsets(text: string): { url: string; range?: string }[] {
  // Code points, not UTF-16 units, so a character outside the BMP counts once.
  const codes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 0x20) codes.push(code);
  }
  if (codes.length === 0) return [];
  const subsets: { url: string; range?: string }[] = [{ url: latinUrl }];
  if (codes.some(inLatinExt))
    subsets.push({ url: latinExtUrl, range: LATIN_EXT_RANGE });
  return subsets;
}

async function dataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(`The font file returned ${response.status}`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("The font file did not load"));
    reader.onerror = () =>
      reject(reader.error ?? new Error("The font file did not load"));
    reader.readAsDataURL(new Blob([blob], { type: "font/woff2" }));
  });
}

/**
 * Builds @font-face rules that embed only the subsets that the text needs.
 * The Latin Extended rule comes last, so a browser tries it first for its range.
 */
export async function fontFaceCss(
  family: string,
  text: string,
  load: (url: string) => Promise<string> = dataUrl,
): Promise<string> {
  const rules = await Promise.all(
    fontSubsets(text).map(async ({ url, range }) => {
      const source = await load(url);
      const unicode = range === undefined ? "" : `unicode-range:${range};`;
      return `@font-face{font-family:"${family}";font-weight:200 800;src:url(${source}) format("woff2");${unicode}}`;
    }),
  );
  return rules.join("");
}
