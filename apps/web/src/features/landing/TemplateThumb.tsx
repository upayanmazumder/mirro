import {
  createObject,
  readObjects,
  type BoardObject,
  type Template,
} from "@mirro/board-model";
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { subscribeTheme } from "../../lib/theme";
import { readTheme } from "../canvas/draw";
import { exportArea } from "../canvas/export/area";
import { paintBoard } from "../canvas/export/png";

const WIDTH = 320;
const HEIGHT = 200;

function templateObjects(template: Template | null): BoardObject[] {
  if (template === null) return [];
  const doc = new Y.Doc();
  // The drawing needs only the boxes and text, so frames do not adopt their notes here.
  for (const { id, type, x, y, w, h, text } of template.objects)
    createObject(doc, { type, x, y, w, h, text }, { createdBy: "sample", id });
  return readObjects(doc);
}

/** A small drawing of a template, painted with the board's own paint functions. Blank has no template. */
export function TemplateThumb({ template }: { template: Template | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [objects] = useState(() => templateObjects(template));
  const [themeVersion, setThemeVersion] = useState(0);

  useEffect(() => {
    const bump = () => setThemeVersion((value) => value + 1);
    void document.fonts.ready.then(bump);
    return subscribeTheme(bump);
  }, []);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    element.width = WIDTH * dpr;
    element.height = HEIGHT * dpr;
    const byId = new Map(objects.map((object) => [object.id, object]));
    const fit = exportArea(objects, (id) => byId.get(id)) ?? {
      x: 0,
      y: 0,
      w: WIDTH,
      h: HEIGHT,
    };
    // Widen the shorter side, so the drawing keeps its shape and sits in the middle.
    const scale = Math.min(WIDTH / fit.w, HEIGHT / fit.h);
    const w = WIDTH / scale;
    const h = HEIGHT / scale;
    const area = {
      x: fit.x - (w - fit.w) / 2,
      y: fit.y - (h - fit.h) / 2,
      w,
      h,
    };
    paintBoard(
      ctx,
      {
        objects,
        resolve: (id) => byId.get(id),
        area,
        theme: readTheme(element),
      },
      scale * dpr,
    );
  }, [objects, themeVersion]);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className="rounded-card border-line block aspect-[16/10] w-full border"
    />
  );
}
