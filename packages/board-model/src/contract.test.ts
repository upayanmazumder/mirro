import { readFileSync } from "node:fs";

import { load } from "js-yaml";
import { describe, expect, it } from "vitest";

import {
  MAX_COORDINATE,
  MAX_FONT_SIZE,
  MAX_STYLE_LENGTH,
  MAX_TEXT_LENGTH,
  MIN_FONT_SIZE,
} from "./limits";
import { ANCHORS, OBJECT_TYPES, TEXT_ALIGNS } from "./types";

interface Property {
  enum?: string[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
}

// The board document and the public HTTP contract describe the same objects,
// so this test fails when one side changes without the other.
function schema(name: string): Record<string, Property> {
  const file = new URL(
    `../../../api/public/components/schemas/${name}.yaml`,
    import.meta.url,
  );
  return (
    load(readFileSync(file, "utf8")) as { properties: Record<string, Property> }
  ).properties;
}

describe("the HTTP contract", () => {
  it("uses the same enums", () => {
    expect(schema("BoardObject").type?.enum).toEqual([...OBJECT_TYPES]);
    expect(schema("Endpoint").anchor?.enum).toEqual([...ANCHORS]);
    expect(schema("Style").align?.enum).toEqual([...TEXT_ALIGNS]);
  });

  it("uses the same limits", () => {
    const object = schema("BoardObject");
    expect(object.x?.maximum).toBe(MAX_COORDINATE);
    expect(object.x?.minimum).toBe(-MAX_COORDINATE);
    expect(object.w?.maximum).toBe(MAX_COORDINATE);
    expect(object.text?.maxLength).toBe(MAX_TEXT_LENGTH);
    const style = schema("Style");
    expect(style.fill?.maxLength).toBe(MAX_STYLE_LENGTH);
    expect(style.fontSize?.minimum).toBe(MIN_FONT_SIZE);
    expect(style.fontSize?.maximum).toBe(MAX_FONT_SIZE);
  });
});
