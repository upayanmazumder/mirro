import type { Point } from "@mirro/board-model";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useTouchFirst } from "../../lib/keys";
import { prefersReducedMotion } from "../../lib/motion";
import { themeStore } from "../../lib/theme";
import { Button } from "../../ui/Button";
import { Mo, type MoPose } from "../../ui/brand/Mo";
import { readTheme } from "../canvas/draw";
import { paintSample } from "./paint";
import {
  addFrames,
  createSampleDoc,
  groupedArrangement,
  GROUPS,
  moveNote,
  notePlaces,
  placeBetween,
  raiseNote,
  removeFrames,
  sampleObjects,
  sampleSize,
  scatteredArrangement,
  type SampleLayout,
} from "./sampleBoard";
import { useElementWidth } from "./useElementWidth";

/** Below this width the groups stack, so the notes stay large enough to read. */
const WIDE_PX = 720;
const THINK_MS = 700;
const MOVE_MS = 600;
const STEP = 8;
const BIG_STEP = 32;

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

const GROUP_NAMES = GROUPS.map((group) => group.label);
const GROUPED_MESSAGE = `Mo grouped the notes into ${GROUP_NAMES.slice(0, -1).join(", ")} and ${GROUP_NAMES.at(-1) ?? ""}.`;

interface Drag {
  id: string;
  pointer: Point;
  origin: Point;
}

/**
 * A sample board that runs only in the browser. Visitors move the notes with a pointer or the arrow keys,
 * and "Group these notes" moves them into three labeled groups, as Mo does on a real board.
 */
export function MiniBoard() {
  const [host, width] = useElementWidth();
  const layout: SampleLayout = width >= WIDE_PX ? "wide" : "narrow";
  return (
    <div ref={host}>
      {width > 0 ? (
        // A new layout starts a new board, so a move that was running cannot leave stale state.
        <SampleBoard key={layout} layout={layout} width={width} />
      ) : null}
    </div>
  );
}

function SampleBoard({
  layout,
  width,
}: {
  layout: SampleLayout;
  width: number;
}) {
  const size = sampleSize(layout);
  const scale = width / size.w;
  const [doc] = useState(() => createSampleDoc(layout));
  const [objects, setObjects] = useState(() => sampleObjects(doc));
  const [themeVersion, setThemeVersion] = useState(0);
  const [grouped, setGrouped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pose, setPose] = useState<MoPose>("idle");
  const [message, setMessage] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const frameAlpha = useRef(1);
  const drag = useRef<Drag | null>(null);
  const motion = useMotion();
  const hint = useId();
  const touchFirst = useTouchFirst();
  // The buttons keep one order, so a raised note keeps focus. The z-index follows the paint order.
  const notes = objects
    .map((object, layer) => ({ object, layer }))
    .filter(({ object }) => object.type === "sticky")
    .sort((a, b) => (a.object.id < b.object.id ? -1 : 1));

  useEffect(() => {
    const read = () => setObjects(sampleObjects(doc));
    doc.on("update", read);
    return () => doc.off("update", read);
  }, [doc]);

  useEffect(() => {
    const bump = () => setThemeVersion((value) => value + 1);
    // The notes are painted, so they paint again once the board font loads.
    void document.fonts.ready.then(bump);
    return themeStore.subscribe(bump);
  }, []);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    element.width = Math.round(size.w * scale * dpr);
    element.height = Math.round(size.h * scale * dpr);
    paintSample(ctx, objects, readTheme(element), {
      scale,
      dpr,
      size,
      frameAlpha: frameAlpha.current,
    });
  }, [objects, scale, size, themeVersion]);

  async function arrange(grouping: boolean) {
    setBusy(true);
    setMessage("");
    if (grouping) {
      setPose("think");
      await motion.wait(THINK_MS);
    }
    const from = notePlaces(doc);
    const target = grouping
      ? groupedArrangement(layout)
      : scatteredArrangement(layout);
    if (grouping) {
      frameAlpha.current = 0;
      addFrames(doc, target.frames);
    }
    await motion.run(MOVE_MS, (t) => {
      frameAlpha.current = grouping ? t : 1 - t;
      placeBetween(doc, from, target.notes, t);
    });
    if (!grouping) {
      removeFrames(doc);
      frameAlpha.current = 1;
    }
    setPose(grouping ? "land" : "idle");
    setGrouped(grouping);
    setBusy(false);
    setMessage(grouping ? GROUPED_MESSAGE : "The notes are mixed up again.");
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, origin: Point) {
    if (event.button !== 0 || busy) return;
    const id = event.currentTarget.dataset.id ?? "";
    event.currentTarget.setPointerCapture(event.pointerId);
    raiseNote(doc, id);
    drag.current = {
      id,
      pointer: { x: event.clientX, y: event.clientY },
      origin,
    };
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (current === null) return;
    moveNote(doc, layout, current.id, {
      x: current.origin.x + (event.clientX - current.pointer.x) / scale,
      y: current.origin.y + (event.clientY - current.pointer.y) / scale,
    });
  }

  function nudge(event: KeyboardEvent<HTMLButtonElement>, at: Point) {
    const direction = ARROWS[event.key];
    if (direction === undefined || busy) return;
    event.preventDefault();
    const id = event.currentTarget.dataset.id ?? "";
    const step = event.shiftKey ? BIG_STEP : STEP;
    raiseNote(doc, id);
    moveNote(doc, layout, id, {
      x: at.x + direction.x * step,
      y: at.y + direction.y * step,
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        role="group"
        aria-label="Sample board"
        className="rounded-card border-line shadow-paper relative overflow-hidden border"
      >
        <canvas
          ref={canvas}
          aria-hidden="true"
          className="block"
          style={{ width: size.w * scale, height: size.h * scale }}
        />
        <p id={hint} className="sr-only">
          {touchFirst
            ? "Drag a note to move it."
            : "Drag a note, or use the arrow keys to move it."}
        </p>
        {notes.map(({ object, layer }) => (
          <button
            key={object.id}
            type="button"
            data-id={object.id}
            aria-describedby={hint}
            onPointerDown={(event) => startDrag(event, object)}
            onPointerMove={moveDrag}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            onKeyDown={(event) => nudge(event, object)}
            className="rounded-sticky absolute cursor-grab touch-none active:cursor-grabbing"
            style={{
              left: object.x * scale,
              top: object.y * scale,
              width: object.w * scale,
              height: object.h * scale,
              zIndex: layer,
            }}
          >
            <span className="sr-only">{object.text}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Mo pose={pose} size={72} />
        <Button
          variant="primary"
          className="max-w-full"
          isPending={busy}
          onPress={() => void arrange(!grouped)}
        >
          {grouped ? "Mix them up again" : "Group these notes"}
        </Button>
        <p role="status" className="text-muted">
          {pose === "think" ? "Mo is reading the notes." : message}
        </p>
      </div>
      <p className="text-muted text-sm">
        Sample. Mo groups notes by their words on real boards.
      </p>
    </div>
  );
}

/** Timed steps that stop when the board unmounts. Reduced motion skips straight to the end. */
function useMotion() {
  const stop = useRef<() => void>(() => undefined);
  useEffect(() => () => stop.current(), []);
  return {
    wait(ms: number): Promise<void> {
      if (prefersReducedMotion()) return Promise.resolve();
      // The ES2023 lib has no Promise.withResolvers.
      return new Promise((resolve) => {
        const timer = setTimeout(resolve, ms);
        stop.current = () => clearTimeout(timer);
      });
    },
    run(ms: number, step: (t: number) => void): Promise<void> {
      if (prefersReducedMotion()) {
        step(1);
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        const start = performance.now();
        let frame = requestAnimationFrame(function tick(now) {
          const t = Math.min((now - start) / ms, 1);
          // Cubic ease-out: fast at the start, slow at the end.
          step(1 - (1 - t) ** 3);
          if (t < 1) frame = requestAnimationFrame(tick);
          else resolve();
        });
        stop.current = () => cancelAnimationFrame(frame);
      });
    },
  };
}
