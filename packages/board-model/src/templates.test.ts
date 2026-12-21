import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createObject } from "./mutate";
import { readObjects } from "./read";
import { getTemplate, templates } from "./templates";
import { OBJECT_TYPES } from "./types";

describe("templates", () => {
  it("holds the retro and user-journey templates", () => {
    expect(templates.map((template) => template.id)).toEqual([
      "retro",
      "user-journey",
    ]);
    expect(getTemplate("retro")?.name).toBe("Retrospective");
    expect(getTemplate("missing")).toBeUndefined();
  });

  it.each(templates.map((template) => [template.id, template] as const))(
    "%s uses known types and frame parents and loads into a board",
    (_, template) => {
      const frames = new Set(
        template.objects
          .filter((object) => object.type === "frame")
          .map((object) => object.id),
      );
      const doc = new Y.Doc();
      for (const object of template.objects) {
        expect(OBJECT_TYPES).toContain(object.type);
        if ("parent" in object) expect(frames.has(object.parent)).toBe(true);
        createObject(doc, object, { createdBy: "template", id: object.id });
      }
      expect(readObjects(doc)).toHaveLength(template.objects.length);
    },
  );
});
