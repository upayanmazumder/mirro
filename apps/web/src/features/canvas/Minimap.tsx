import {
  bounds,
  unionBounds,
  type BoardObject,
  type Point,
  type Rect,
} from "@mirro/board-model";
import { Map as MapIcon, Minimize2 } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";
import { themeStore } from "../../lib/theme";
import { throttleRaf } from "../../lib/timing";
import { Button } from "../../ui/Button";
import { Tooltip } from "../../ui/Tooltip";
import { centerOn, viewport } from "./camera";
import { readTheme, shapePaint, type Theme } from "./draw";
import type { Scene } from "./scene";
import type { CanvasStore } from "./store";

const WIDTH = 200;
const HEIGHT = 140;
const MINIMAP_KEY = "mirro.minimap";
/** Room around the content inside the map, in map pixels. */
const INSET = 8;
/** Arrow keys move the view by this part of its size. With Shift they move a whole view. */
const KEY_STEP = 0.25;

/** How board units map to map pixels: map = (board - origin) * scale. */
interface MapTransform {
  origin: Point;
  scale: number;
}

function isShown(): boolean {
  try {
    return localStorage.getItem(MINIMAP_KEY) !== "hidden";
  } catch {
    return true;
  }
}

function saveShown(shown: boolean): void {
  try {
    localStorage.setItem(MINIMAP_KEY, shown ? "shown" : "hidden");
  } catch {
    // Without storage the map shows again on the next visit, which is harmless.
  }
}

const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Fits the objects and the view into the map, centered, with an inset. */
function mapTransform(content: Rect): MapTransform {
  const scale = Math.min(
    (WIDTH - INSET * 2) / Math.max(content.w, 1),
    (HEIGHT - INSET * 2) / Math.max(content.h, 1),
  );
  return {
    scale,
    origin: {
      x: content.x + content.w / 2 - WIDTH / (2 * scale),
      y: content.y + content.h / 2 - HEIGHT / (2 * scale),
    },
  };
}

/** Paints one object in map pixels, turned like on the board. */
function paintObject(
  ctx: CanvasRenderingContext2D,
  object: BoardObject,
  theme: Theme,
  at: (point: Point) => Point,
  scale: number,
): void {
  if (object.type === "connector") return;
  const start = at(object);
  // Tiny objects still show as a dot.
  const w = Math.max(object.w * scale, 2);
  const h = Math.max(object.h * scale, 2);
  ctx.save();
  ctx.translate(
    start.x + (object.w * scale) / 2,
    start.y + (object.h * scale) / 2,
  );
  ctx.rotate((object.rotation * Math.PI) / 180);
  ctx.translate(-w / 2, -h / 2);
  if (object.type === "path") {
    ctx.strokeStyle = object.style.stroke ?? theme.ink;
    ctx.beginPath();
    for (let index = 0; index + 1 < object.points.length; index += 2)
      ctx.lineTo(
        (object.points[index] ?? 0) * scale,
        (object.points[index + 1] ?? 0) * scale,
      );
    ctx.stroke();
  } else {
    const { fill, stroke } = shapePaint(object, theme);
    if (fill !== null) {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, w, h);
    }
    if (stroke !== null || fill === null) {
      ctx.strokeStyle = object.type === "text" ? theme.ink : theme.line;
      ctx.strokeRect(0, 0, w, h);
    }
  }
  ctx.restore();
}

/**
 * Paints every object as a box in its fill, and this user's view as an accent box.
 * Without a fixed transform, the map fits the objects and the view.
 */
function paintMap(
  ctx: CanvasRenderingContext2D,
  objects: readonly BoardObject[],
  view: Rect,
  theme: Theme,
  ratio: number,
  fixed: MapTransform | null,
): MapTransform {
  const transform =
    fixed ??
    mapTransform(
      unionBounds([
        view,
        ...objects.filter((object) => object.type !== "connector").map(bounds),
      ]) ?? view,
    );
  const { origin, scale } = transform;
  const at = (point: Point): Point => ({
    x: (point.x - origin.x) * scale,
    y: (point.y - origin.y) * scale,
  });
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.lineWidth = 1;
  for (const object of objects) paintObject(ctx, object, theme, at, scale);
  const box = at(view);
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = theme.accent;
  ctx.fillRect(box.x, box.y, view.w * scale, view.h * scale);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(box.x, box.y, view.w * scale, view.h * scale);
  return transform;
}

interface MinimapProps {
  scene: Scene;
  store: CanvasStore;
  /** The canvas element. Its size is the size of the view. */
  host: RefObject<HTMLElement | null>;
}

/** Arrow keys move the view by part of its size. */
function moveByKey(
  event: KeyboardEvent,
  store: CanvasStore,
  surface: HTMLElement,
): void {
  const direction = ARROWS[event.key];
  if (direction === undefined) return;
  // The canvas also moves the selection with arrows, so the map keeps these keys to itself.
  event.preventDefault();
  const { camera, setCamera } = store.getState();
  const view = viewport(camera, surface.clientWidth, surface.clientHeight);
  const part = event.shiftKey ? 1 : KEY_STEP;
  setCamera({
    ...camera,
    x: camera.x + direction[0] * view.w * part,
    y: camera.y + direction[1] * view.h * part,
  });
}

/** A small map of the whole board. Click or drag on it to move the view there. */
export function Minimap({ scene, store, host }: MinimapProps) {
  const [shown, setShown] = useState(isShown);
  const canvas = useRef<HTMLCanvasElement>(null);
  const region = useRef<HTMLDivElement>(null);
  // The map rescales as the view moves, so a drag keeps the scale it started with.
  const transform = useRef<MapTransform | null>(null);
  const dragging = useRef(false);
  const repaint = useRef<(() => void) | null>(null);
  const help = useId();

  useEffect(() => {
    const element = canvas.current;
    const surface = host.current;
    const keys = region.current;
    if (!shown || element === null || surface === null || keys === null) return;
    // Like the canvas, the map listens for keys directly, because its role is an application.
    const onKey = (event: KeyboardEvent) => moveByKey(event, store, surface);
    keys.addEventListener("keydown", onKey);
    const ratio = devicePixelRatio;
    element.width = WIDTH * ratio;
    element.height = HEIGHT * ratio;
    let theme = readTheme(surface);
    const paint = throttleRaf(() => {
      const ctx = element.getContext("2d");
      if (ctx === null) return;
      const view = viewport(
        store.getState().camera,
        surface.clientWidth,
        surface.clientHeight,
      );
      transform.current = paintMap(
        ctx,
        scene.snapshot(),
        view,
        theme,
        ratio,
        dragging.current ? transform.current : null,
      );
    });
    repaint.current = paint;
    paint();
    const stopScene = scene.subscribe(() => paint());
    const stopStore = store.subscribe((state, previous) => {
      if (state.camera !== previous.camera) paint();
    });
    const stopTheme = themeStore.subscribe(() => {
      theme = readTheme(surface);
      paint();
    });
    const observer = new ResizeObserver(() => paint());
    observer.observe(surface);
    return () => {
      repaint.current = null;
      paint.cancel();
      stopScene();
      stopStore();
      stopTheme();
      observer.disconnect();
      keys.removeEventListener("keydown", onKey);
    };
  }, [host, scene, shown, store]);

  const toggle = (next: boolean) => {
    setShown(next);
    saveShown(next);
  };

  const moveTo = (event: PointerEvent<HTMLCanvasElement>) => {
    const map = transform.current;
    const surface = host.current;
    if (map === null || surface === null) return;
    const box = event.currentTarget.getBoundingClientRect();
    const point = {
      x: map.origin.x + (event.clientX - box.left) / map.scale,
      y: map.origin.y + (event.clientY - box.top) / map.scale,
    };
    const { camera, setCamera } = store.getState();
    setCamera(
      centerOn(camera, point, surface.clientWidth, surface.clientHeight),
    );
  };

  // After a drag the map fits the content again.
  const endDrag = () => {
    dragging.current = false;
    repaint.current?.();
  };

  if (!shown)
    return (
      <div
        data-corner-control
        className="rounded-card border-line bg-surface shadow-paper absolute end-3 bottom-[4.5rem] z-10 border p-1 @max-[63rem]:bottom-[8.25rem]"
      >
        <Tooltip label="Show map" placement="start">
          <Button
            variant="quiet"
            isIconOnly
            aria-label="Show map"
            onPress={() => toggle(true)}
          >
            <MapIcon aria-hidden size={20} />
          </Button>
        </Tooltip>
      </div>
    );
  return (
    <div
      data-corner-control
      className="rounded-card border-line bg-surface shadow-paper absolute end-3 bottom-[4.5rem] z-10 overflow-hidden border @max-[63rem]:bottom-[8.25rem]"
    >
      <p id={help} hidden>
        Click or drag on the map to move the view there. Press the arrow keys to
        move the view. Hold Shift to move it farther.
      </p>
      <div
        role="application"
        aria-roledescription="map"
        aria-label="Board map"
        aria-describedby={help}
        tabIndex={0}
        ref={region}
        className="outline-offset-[-2px]"
      >
        <canvas
          ref={canvas}
          aria-hidden
          className="block cursor-pointer touch-none"
          style={{ width: WIDTH, height: HEIGHT }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            dragging.current = true;
            moveTo(event);
          }}
          onPointerMove={(event) => {
            if (dragging.current) moveTo(event);
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
      </div>
      <Tooltip label="Hide map" placement="start">
        <Button
          variant="quiet"
          size="sm"
          isIconOnly
          aria-label="Hide map"
          className="bg-surface/90 absolute end-1 top-1"
          onPress={() => toggle(false)}
        >
          <Minimize2 aria-hidden size={16} />
        </Button>
      </Tooltip>
    </div>
  );
}
