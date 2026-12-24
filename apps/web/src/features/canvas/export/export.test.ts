import type { BoardObject, PathObject, ShapeObject } from "@mirro/board-model";
import { describe, expect, it, vi } from "vitest";
import { EXPORT_THEME, exportArea, type ExportInput } from "./area";
import { fontFaceCss, fontSubsets } from "./font";
import { MAX_PNG_SIDE, paintBoard, pngScale } from "./png";
import { fileName } from "./run";
import { exportSvg } from "./svg";

function shape(overrides: Partial<ShapeObject>): ShapeObject {
  return {
    id: "a",
    type: "rect",
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    rotation: 0,
    text: "",
    z: "a0",
    parent: null,
    style: {},
    locked: false,
    createdBy: "u",
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const measure = (_font: string, text: string) => text.length * 10;

function input(objects: BoardObject[]): ExportInput {
  const lookup = new Map(objects.map((object) => [object.id, object]));
  const resolve = (id: string) => lookup.get(id);
  const area = exportArea(objects, resolve);
  if (area === null) throw new Error("empty");
  return { objects, resolve, area, theme: EXPORT_THEME };
}

describe("exportArea", () => {
  it("adds a margin around the objects", () => {
    expect(exportArea([shape({ x: 10, y: 20 })], () => undefined)).toEqual({
      x: -14,
      y: -4,
      w: 148,
      h: 98,
    });
  });

  it("returns null for an empty board", () => {
    expect(exportArea([], () => undefined)).toBeNull();
  });
});

describe("exportSvg", () => {
  it("exports a smooth path with its own stroke and rounded ends", () => {
    const drawing: PathObject = {
      ...shape({ x: 12, y: 24 }),
      type: "path",
      points: [0, 0, 20, 30, 40, 10, 60, 50],
      style: { stroke: "#123456", strokeWidth: 8 },
    };
    const svg = exportSvg(input([drawing]), { measure });
    expect(svg).toContain('transform="translate(12 24)"');
    expect(svg).toContain('d="M0 0Q20 30 30 20Q40 10 50 30L60 50"');
    expect(svg).toContain(
      'stroke="#123456" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"',
    );
    const quadraticCurveTo = vi.fn();
    const state: Record<string, unknown> = { quadraticCurveTo };
    const ctx = new Proxy(state, {
      get: (target, key) => target[String(key)] ?? (() => undefined),
    }) as unknown as CanvasRenderingContext2D;
    paintBoard(ctx, input([drawing]), 2);
    expect(quadraticCurveTo.mock.calls).toEqual([
      [20, 30, 30, 20],
      [40, 10, 50, 30],
    ]);
    expect(ctx.strokeStyle).toBe("#123456");
    expect(ctx.lineWidth).toBe(8);
    expect(ctx.lineCap).toBe("round");
    expect(ctx.lineJoin).toBe("round");
  });

  it("writes wrapped text as tspans and escapes it", () => {
    const svg = exportSvg(
      input([shape({ type: "sticky", text: "a < b & c d", w: 80 })]),
      { measure },
    );
    expect(svg).toContain("<tspan");
    expect(svg).toContain(">a &lt; b</tspan>");
    expect(svg).toContain(">&amp; c d</tspan>");
    expect(svg.match(/<tspan/g)).toHaveLength(2);
    expect(svg).toContain('text-anchor="middle"');
  });

  it("clips shape text to the outline and leaves free text unclipped", () => {
    const svg = exportSvg(
      input([
        shape({ id: "e", type: "ellipse", text: "hi" }),
        shape({ id: "t", type: "text", text: "hi" }),
      ]),
      { measure },
    );
    expect(svg).toContain('<clipPath id="text-clip-0"><ellipse');
    expect(svg).toContain('<g clip-path="url(#text-clip-0)"><text');
    expect(svg.match(/<clipPath/g)).toHaveLength(1);
  });

  it("rotates shapes around their center and dashes frames", () => {
    const svg = exportSvg(
      input([shape({ type: "frame", rotation: 30, w: 200, h: 100 })]),
      { measure },
    );
    expect(svg).toContain("rotate(30 100 50)");
    expect(svg).toContain('stroke-dasharray="6 4"');
  });

  it("draws connectors with an arrowhead", () => {
    const connector: BoardObject = {
      ...shape({ id: "c", x: 0, y: 0, w: 100, h: 0 }),
      type: "connector",
      from: { objectId: null, anchor: "center", x: 0, y: 0 },
      to: { objectId: null, anchor: "center", x: 100, y: 0 },
    };
    const svg = exportSvg(input([connector]), { measure });
    expect(svg).toContain('d="M0 0L100 0"');
    expect(svg).toContain("<polygon");
  });

  it("embeds the font rules in the style element", () => {
    const svg = exportSvg(input([shape({ text: "x" })]), {
      measure,
      fontCss: "@font-face{}",
    });
    expect(svg).toContain("<style><![CDATA[@font-face{}]]></style>");
  });
});

describe("fontSubsets", () => {
  it("needs no font for a board without text", () => {
    expect(fontSubsets("  \n")).toEqual([]);
  });

  it("adds the Latin Extended file only for its characters", () => {
    expect(fontSubsets("Retro")).toHaveLength(1);
    const subsets = fontSubsets("Łódź");
    expect(subsets).toHaveLength(2);
    expect(subsets[1]?.range).toContain("U+0100-02BA");
  });

  it("builds one @font-face rule for each subset", async () => {
    const load = vi.fn(() => Promise.resolve("data:font/woff2;base64,AA=="));
    const css = await fontFaceCss("Family", "Łódź", load);
    expect(load).toHaveBeenCalledTimes(2);
    expect(css.match(/@font-face/g)).toHaveLength(2);
    expect(css).toContain("unicode-range:");
  });
});

describe("pngScale", () => {
  it("uses 2x and shrinks boards past the size limit", () => {
    expect(pngScale({ x: 0, y: 0, w: 500, h: 300 })).toBe(2);
    expect(pngScale({ x: 0, y: 0, w: 32_768, h: 10 }) * 32_768).toBe(
      MAX_PNG_SIDE,
    );
  });

  it("paints shapes and connectors in the given order", () => {
    const calls: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_target, key) => {
          if (key === "measureText") return () => ({ width: 1 });
          return (...args: unknown[]) => {
            calls.push(String(key));
            return args;
          };
        },
        set: () => true,
      },
    ) as CanvasRenderingContext2D;
    paintBoard(ctx, input([shape({ type: "ellipse" })]), 2);
    expect(calls[0]).toBe("setTransform");
    expect(calls).toContain("fillRect");
    expect(calls).toContain("ellipse");
  });
});

describe("fileName", () => {
  it("turns the board name into a safe file name", () => {
    expect(fileName(" Q3 plan: draft/2 ", "pdf")).toBe("Q3-plan-draft-2.pdf");
    expect(fileName("***", "png")).toBe("board.png");
  });
});
