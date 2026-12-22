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

/** Phones keep the tools that work well with one finger. The keys still pick every tool. */
const PHONE_TOOLS: Partial<Record<ToolId, true>> = {
  select: true,
  sticky: true,
  pan: true,
};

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
                className={`rounded-control text-ink hovered:bg-paper selected:bg-accent selected:text-on-accent pressed:scale-[.96] size-10 place-items-center transition-[transform,background-color] duration-(--dur-fast) pointer-coarse:size-11 ${PHONE_TOOLS[id] ? "grid" : "hidden md:grid"}`}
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
