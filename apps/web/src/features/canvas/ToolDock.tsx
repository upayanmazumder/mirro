import {
  Circle,
  Frame,
  Hand,
  type LucideIcon,
  MousePointer2,
  PenLine,
  Redo2,
  Spline,
  Square,
  StickyNote,
  Type,
  Undo2,
} from "lucide-react";
import { useSyncExternalStore, type ReactNode } from "react";
import { ToggleButton, ToggleButtonGroup } from "react-aria-components";
import { useStore } from "zustand";
import { MOD } from "../../lib/keys";
import { Button } from "../../ui/Button";
import { Tooltip } from "../../ui/Tooltip";
import type { CanvasSession } from "./session";
import { stepHistory } from "./shortcuts";
import { TOOLS, type ToolId } from "./tools";

export const toolIcons: Record<ToolId, LucideIcon> = {
  select: MousePointer2,
  sticky: StickyNote,
  rect: Square,
  ellipse: Circle,
  text: Type,
  connector: Spline,
  frame: Frame,
  pen: PenLine,
  pan: Hand,
};

/**
 * Phones keep the tools that work well with one finger in the dock.
 * The other tools wait in the More sheet, and the dock shows the one that is active.
 */
const PHONE_TOOLS: Partial<Record<ToolId, true>> = {
  select: true,
  sticky: true,
  pan: true,
};

/** The tools that phones pick in the More sheet. */
const SHEET_TOOLS = TOOLS.filter(
  (entry) => entry.edits && !PHONE_TOOLS[entry.id],
);

interface ToolDockProps {
  session: Pick<CanvasSession, "scene" | "store" | "undo">;
  canEdit: boolean;
  announce: (message: string) => void;
  /** Buttons that the page adds after Undo and Redo. People who can edit get them. */
  actions?: ReactNode;
  /** What `actions` offers, in a single button for phones. Without it phones get no such controls. */
  more?: ReactNode;
  /** Controls that the page adds at the end, such as the Panels button on phones. */
  end?: ReactNode;
}

function Divider({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`bg-line mx-1 h-6 w-px shrink-0 ${className}`}
    />
  );
}

/** The floating dock at the bottom of the canvas. Viewers get only the tools that do not edit. */
export function ToolDock({
  session,
  canEdit,
  announce,
  actions,
  more,
  end,
}: ToolDockProps) {
  const { store, undo } = session;
  const tool = useStore(store, (state) => state.tool);
  const setTool = useStore(store, (state) => state.setTool);
  const canUndo = useSyncExternalStore(undo.subscribe, undo.canUndo);
  const canRedo = useSyncExternalStore(undo.subscribe, undo.canRedo);
  const tools = TOOLS.filter((entry) => canEdit || !entry.edits);
  return (
    <div
      data-canvas-keys
      className="rounded-card border-line bg-surface shadow-float absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center border p-1"
    >
      <ToggleButtonGroup
        aria-label="Tools"
        orientation="horizontal"
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={[tool]}
        onSelectionChange={(keys) => {
          const [next] = keys;
          const match = TOOLS.find((entry) => entry.id === next);
          if (match !== undefined) setTool(match.id);
        }}
        className="flex items-center gap-1"
      >
        {tools.map(({ id, name, key }) => {
          const Icon = toolIcons[id];
          return (
            <Tooltip key={id} label={name} shortcut={key}>
              <ToggleButton
                id={id}
                aria-label={name}
                aria-keyshortcuts={key}
                className={`rounded-control text-ink hovered:bg-paper selected:bg-accent selected:text-on-accent pressed:scale-[.96] size-10 place-items-center transition-[transform,background-color] duration-(--dur-fast) max-md:size-11 pointer-coarse:size-11 ${PHONE_TOOLS[id] || id === tool ? "grid" : "hidden md:grid"}`}
              >
                <Icon aria-hidden size={20} />
              </ToggleButton>
            </Tooltip>
          );
        })}
      </ToggleButtonGroup>
      {canEdit ? (
        <>
          <Divider className="max-md:hidden" />
          <div className="flex items-center gap-1 max-md:hidden">
            <Tooltip label="Undo" shortcut={`${MOD} Z`}>
              <Button
                variant="quiet"
                isIconOnly
                aria-label="Undo"
                aria-keyshortcuts="Control+Z"
                isDisabled={!canUndo}
                onPress={() => stepHistory({ ...session, announce }, "undo")}
              >
                <Undo2 aria-hidden size={20} />
              </Button>
            </Tooltip>
            <Tooltip label="Redo" shortcut={`${MOD} Shift Z`}>
              <Button
                variant="quiet"
                isIconOnly
                aria-label="Redo"
                aria-keyshortcuts="Control+Shift+Z"
                isDisabled={!canRedo}
                onPress={() => stepHistory({ ...session, announce }, "redo")}
              >
                <Redo2 aria-hidden size={20} />
              </Button>
            </Tooltip>
          </div>
          {actions === undefined ? null : (
            <>
              <Divider className="max-md:hidden" />
              <div className="flex items-center gap-1 max-md:hidden">
                {actions}
              </div>
            </>
          )}
        </>
      ) : null}
      {canEdit && more !== undefined ? (
        <>
          <Divider className="md:hidden" />
          <div className="flex items-center md:hidden">{more}</div>
        </>
      ) : null}
      {end === undefined ? null : (
        <>
          <Divider className="md:hidden" />
          {end}
        </>
      )}
    </div>
  );
}

interface ToolSheetProps {
  session: Pick<CanvasSession, "store">;
  /** Runs after a tool is picked, for example to close the sheet. */
  onPick: () => void;
}

/** The drawing tools that do not fit in the phone dock, for the More sheet. */
export function ToolSheet({ session, onPick }: ToolSheetProps) {
  const tool = useStore(session.store, (state) => state.tool);
  const setTool = useStore(session.store, (state) => state.setTool);
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-xl">Draw</h2>
      <ToggleButtonGroup
        aria-label="Drawing tools"
        selectionMode="single"
        selectedKeys={[tool]}
        onSelectionChange={(keys) => {
          const [next] = keys;
          const match = SHEET_TOOLS.find((entry) => entry.id === next);
          if (match === undefined) return;
          setTool(match.id);
          onPick();
        }}
        className="grid grid-cols-3 gap-1"
      >
        {SHEET_TOOLS.map(({ id, name }) => {
          const Icon = toolIcons[id];
          return (
            <ToggleButton
              key={id}
              id={id}
              className="rounded-control text-ink hovered:bg-paper selected:bg-accent selected:text-on-accent focus-visible:outline-accent flex min-h-14 min-w-11 flex-col items-center justify-center gap-1 p-1 text-xs font-bold outline-offset-2 focus-visible:outline-2"
            >
              <Icon aria-hidden size={20} />
              {name}
            </ToggleButton>
          );
        })}
      </ToggleButtonGroup>
    </div>
  );
}
