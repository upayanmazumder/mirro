import type { BoardObject, Point, TextAlign } from "@mirro/board-model";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Ellipsis,
  Lock,
  LockOpen,
  type LucideIcon,
  MessageSquarePlus,
} from "lucide-react";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ToggleButton,
  ToggleButtonGroup,
  Toolbar,
  type Key,
} from "react-aria-components";
import { Button } from "../../ui/Button";
import { ColorSwatches } from "../../ui/ColorSwatches";
import { Tooltip } from "../../ui/Tooltip";
import { AlignMenu } from "./AlignMenu";
import type { Camera } from "./camera";
import { setLocked, setStyle } from "./commands";
import { editable, screenBox, sharedStyle } from "./selection-style";
import type { CanvasSession } from "./session";
import { EDGE, toolbarTop } from "./toolbar-place";
import { useStackBox } from "./useStackBox";

const TEXT_SIZES = [
  { id: 14, label: "S", name: "Small text" },
  { id: 18, label: "M", name: "Medium text" },
  { id: 28, label: "L", name: "Large text" },
] as const;

const TEXT_ALIGNS: { id: TextAlign; name: string; icon: LucideIcon }[] = [
  { id: "left", name: "Align text left", icon: AlignLeft },
  { id: "center", name: "Align text center", icon: AlignCenter },
  { id: "right", name: "Align text right", icon: AlignRight },
];

const LINE_WIDTHS = [
  { id: 2, name: "Thin line" },
  { id: 4, name: "Medium line" },
  { id: 8, name: "Thick line" },
] as const;

const NO_STACK: RefObject<HTMLElement | null> = { current: null };

const toggleClass =
  "rounded-control text-ink hovered:bg-paper selected:bg-accent-soft selected:font-bold pressed:scale-[.96] grid size-8 place-items-center text-sm transition-[transform,background-color] duration-(--dur-fast) pointer-coarse:size-11";

function Divider() {
  return <span aria-hidden className="bg-line mx-0.5 h-6 w-px shrink-0" />;
}

/** Follows the size of an element, so the toolbar can keep inside the canvas. */
function useSize(target: RefObject<HTMLElement | null> | HTMLElement | null) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element =
      target instanceof HTMLElement ? target : (target?.current ?? null);
    if (element === null) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined)
        setSize({
          width: entry.borderBoxSize[0]?.inlineSize ?? element.offsetWidth,
          height: entry.borderBoxSize[0]?.blockSize ?? element.offsetHeight,
        });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [target]);
  return size;
}

/** True while a pointer is down on the canvas, so the toolbar steps aside during a drag. */
function usePointerDown(host: RefObject<HTMLElement | null>): boolean {
  const [down, setDown] = useState(false);
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const start = (event: PointerEvent) => {
      if (event.button === 0 && event.target instanceof HTMLCanvasElement)
        setDown(true);
    };
    const stop = () => setDown(false);
    element.addEventListener("pointerdown", start);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      element.removeEventListener("pointerdown", start);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [host]);
  return down;
}

interface SelectionToolbarProps {
  session: Pick<CanvasSession, "doc" | "scene" | "host">;
  camera: Camera;
  selection: readonly string[];
  /** Opens the comment form at the point, in canvas element pixels. Without it the toolbar has no Comment button. */
  onComment?: (at: Point) => void;
  /** Opens the context menu of the selection at the point. */
  onMore: (at: Point) => void;
  /** The banners at the top center. The toolbar flips below the selection rather than cover them. */
  stack?: RefObject<HTMLElement | null>;
  /** Renders the reaction control for the selected sticky notes. Without it the toolbar has none. */
  react?: (ids: readonly string[]) => ReactNode;
  /**
   * How far the things that hang under a note reach below it on screen, in pixels, such as reaction chips.
   * When the toolbar flips below the selection it starts under them.
   */
  reserve?: (object: BoardObject, zoom: number) => number;
}

/** Where a pressed button sits in the canvas element, so a popup can open below it. */
function below(target: Element, host: HTMLElement | null): Point {
  const box = target.getBoundingClientRect();
  const origin = host?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return { x: box.left - origin.left, y: box.bottom - origin.top };
}

/**
 * The floating toolbar above the selection. It shows the controls that fit the selected objects.
 * The board page shows it only to people who can edit.
 */
export function SelectionToolbar({
  session,
  camera,
  selection,
  onComment,
  onMore,
  stack,
  react,
  reserve,
}: SelectionToolbarProps) {
  const { doc, scene, host } = session;
  const all = useSyncExternalStore(scene.subscribe, scene.snapshot);
  // A state ref, so the size follows the toolbar each time it mounts.
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const size = useSize(bar);
  const room = useSize(host);
  const dragging = usePointerDown(host);
  const banners = useStackBox(host, stack ?? NO_STACK);
  const chosen = new Set(selection);
  const objects = all.filter((object) => chosen.has(object.id));
  const box = screenBox(objects, camera);
  if (box === null) return null;

  const style = sharedStyle(objects);
  const fills = editable(objects, "fill");
  const texts = editable(objects, "text");
  const lines = editable(objects, "line");
  const unlocked = objects.filter((object) => !object.locked);
  const ids = (list: readonly { id: string }[]) => list.map((item) => item.id);
  const pick = (keys: Set<Key>) => [...keys][0];

  const height = size.height || 44;
  const reach = Math.max(
    box.y + box.h,
    ...objects.map((object) => {
      const extent = reserve?.(object, camera.zoom) ?? 0;
      return extent === 0
        ? 0
        : (object.y + object.h - camera.y) * camera.zoom + extent;
    }),
  );
  const half = size.width / 2;
  const middle = box.x + box.w / 2;
  const left =
    room.width === 0
      ? middle
      : Math.min(
          Math.max(middle, half + EDGE),
          Math.max(half + EDGE, room.width - half - EDGE),
        );
  const top = toolbarTop({
    top: box.y,
    bottom: box.y + box.h,
    reach,
    height,
    span: { left: left - half, right: left + half },
    avoid: banners,
  });

  const groups: ReactNode[] = [];
  if (fills.length > 0)
    groups.push(
      <div key="fill" className="px-1">
        <ColorSwatches
          label="Color"
          value={style.fill}
          onChange={(fill) => setStyle(doc, ids(fills), { fill })}
        />
      </div>,
    );
  if (texts.length > 0)
    groups.push(
      <ToggleButtonGroup
        key="size"
        aria-label="Text size"
        selectionMode="single"
        selectedKeys={style.fontSize === null ? [] : [style.fontSize]}
        onSelectionChange={(keys) => {
          const fontSize = pick(keys);
          if (typeof fontSize === "number")
            setStyle(doc, ids(texts), { fontSize });
        }}
        className="flex gap-0.5"
      >
        {TEXT_SIZES.map(({ id, label, name }) => (
          <Tooltip key={id} label={name}>
            <ToggleButton id={id} aria-label={name} className={toggleClass}>
              {label}
            </ToggleButton>
          </Tooltip>
        ))}
      </ToggleButtonGroup>,
      <ToggleButtonGroup
        key="align"
        aria-label="Text alignment"
        selectionMode="single"
        selectedKeys={style.align === null ? [] : [style.align]}
        onSelectionChange={(keys) => {
          const next = pick(keys);
          const match = TEXT_ALIGNS.find((entry) => entry.id === next);
          if (match !== undefined)
            setStyle(doc, ids(texts), { align: match.id });
        }}
        className="flex gap-0.5"
      >
        {TEXT_ALIGNS.map(({ id, name, icon: Icon }) => (
          <Tooltip key={id} label={name}>
            <ToggleButton id={id} aria-label={name} className={toggleClass}>
              <Icon aria-hidden size={16} />
            </ToggleButton>
          </Tooltip>
        ))}
      </ToggleButtonGroup>,
    );
  if (lines.length > 0)
    groups.push(
      <ToggleButtonGroup
        key="line"
        aria-label="Line width"
        selectionMode="single"
        selectedKeys={style.strokeWidth === null ? [] : [style.strokeWidth]}
        onSelectionChange={(keys) => {
          const strokeWidth = pick(keys);
          if (typeof strokeWidth === "number")
            setStyle(doc, ids(lines), { strokeWidth });
        }}
        className="flex gap-0.5"
      >
        {LINE_WIDTHS.map(({ id, name }) => (
          <Tooltip key={id} label={name}>
            <ToggleButton id={id} aria-label={name} className={toggleClass}>
              <span
                aria-hidden
                className="block w-4 rounded-full bg-current"
                style={{ height: id / 2 + 1 }}
              />
            </ToggleButton>
          </Tooltip>
        ))}
      </ToggleButtonGroup>,
    );
  if (objects.length >= 2 && unlocked.length > 0)
    groups.push(
      <AlignMenu
        key="arrange"
        doc={doc}
        scene={scene}
        selection={selection}
        movable={unlocked.length}
      />,
    );
  const stickies = objects.filter((object) => object.type === "sticky");
  if (react !== undefined && stickies.length > 0)
    groups.push(<div key="react">{react(ids(stickies))}</div>);
  const locking = unlocked.length > 0;
  groups.push(
    <div key="actions" className="flex gap-0.5">
      <Tooltip label={locking ? "Lock" : "Unlock"}>
        <Button
          variant="quiet"
          size="sm"
          isIconOnly
          aria-label={locking ? "Lock" : "Unlock"}
          onPress={() => setLocked(doc, selection, locking)}
        >
          {locking ? (
            <Lock aria-hidden size={16} />
          ) : (
            <LockOpen aria-hidden size={16} />
          )}
        </Button>
      </Tooltip>
      {onComment === undefined ? null : (
        <Tooltip label="Comment">
          <Button
            variant="quiet"
            size="sm"
            isIconOnly
            aria-label="Comment"
            onPress={(event) => onComment(below(event.target, host.current))}
          >
            <MessageSquarePlus aria-hidden size={16} />
          </Button>
        </Tooltip>
      )}
      <Tooltip label="More">
        <Button
          variant="quiet"
          size="sm"
          isIconOnly
          aria-label="More"
          onPress={(event) => onMore(below(event.target, host.current))}
        >
          <Ellipsis aria-hidden size={16} />
        </Button>
      </Tooltip>
    </div>,
  );

  return (
    <Toolbar
      ref={setBar}
      aria-label="Selection tools"
      className={`rounded-card border-line bg-surface shadow-float absolute z-10 flex w-max max-w-[calc(100%-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 border p-1 transition-opacity duration-(--dur-fast) ${dragging || size.width === 0 ? "pointer-events-none opacity-0" : "opacity-100"}`}
      style={{ left, top }}
    >
      {groups.flatMap((group, index) =>
        index === 0 ? [group] : [<Divider key={`divider-${index}`} />, group],
      )}
    </Toolbar>
  );
}
