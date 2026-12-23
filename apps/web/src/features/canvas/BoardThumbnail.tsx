import type { BoardObject, ShapeObject, Template } from "@mirro/board-model";
import { useEffect, useRef } from "react";
import { themeStore } from "../../lib/theme";
import { readTheme } from "./draw";
import { exportArea, fitToRatio } from "./export/area";
import { paintBoard } from "./export/png";

/** Turns catalog template objects into board objects, so a thumbnail paints them like the canvas does. */
export function templateObjects(template: Template): BoardObject[] {
  return template.objects.map((object, index): ShapeObject => ({
    ...object,
    parent: ("parent" in object ? object.parent : undefined) ?? null,
    rotation: 0,
    // The catalog lists objects in stacking order.
    z: String(index).padStart(4, "0"),
    style: {},
    locked: false,
    createdBy: "",
    createdAt: 0,
    updatedAt: 0,
  }));
}

type BoardThumbnailProps = {
  objects: readonly BoardObject[];
  /** The drawing size in CSS pixels. */
  width: number;
  height: number;
  /** Sizes the canvas with CSS instead, such as a full-width tile. The drawing keeps its shape. */
  className?: string;
};

/**
 * A small picture of objects, fitted to its box. It paints on a transparent background in the app theme,
 * so the box behind it shows through. It is decorative, so the control around it carries the name.
 */
export function BoardThumbnail({
  objects,
  width,
  height,
  className,
}: BoardThumbnailProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    const paint = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const ctx = canvas.getContext("2d");
      if (ctx === null) return;
      const byId = new Map(objects.map((object) => [object.id, object]));
      const resolve = (id: string) => byId.get(id);
      const area = exportArea(objects, resolve);
      if (area === null) return;
      const fitted = fitToRatio(area, width / height);
      paintBoard(
        ctx,
        {
          objects,
          resolve,
          area: fitted,
          theme: { ...readTheme(canvas), paper: "transparent" },
        },
        canvas.width / fitted.w,
      );
    };
    paint();
    // Text needs the board font, which may still be loading.
    void document.fonts.ready.then(paint);
    return themeStore.subscribe(paint);
  }, [objects, width, height]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={className ?? "block"}
      style={className === undefined ? { width, height } : undefined}
    />
  );
}
