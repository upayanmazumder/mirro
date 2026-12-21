import {
  Circle,
  Frame,
  Hand,
  type LucideIcon,
  MousePointer2,
  Spline,
  Square,
  StickyNote,
  Type,
} from "lucide-react";
import {
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { useStore } from "zustand";
import type { CanvasStore } from "./store";
import { TOOLS, type ToolId } from "./tools";

const icons: Record<ToolId, LucideIcon> = {
  select: MousePointer2,
  sticky: StickyNote,
  rect: Square,
  ellipse: Circle,
  text: Type,
  connector: Spline,
  frame: Frame,
  pan: Hand,
};

export function ToolRail({
  store,
  canEdit,
}: {
  store: CanvasStore;
  canEdit: boolean;
}) {
  const tool = useStore(store, (state) => state.tool);
  const setTool = useStore(store, (state) => state.setTool);
  return (
    <ToggleButtonGroup
      data-canvas-keys
      aria-label="Tools"
      orientation="vertical"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[tool]}
      onSelectionChange={(keys) => {
        const [next] = keys;
        const match = TOOLS.find((entry) => entry.id === next);
        if (match !== undefined) setTool(match.id);
      }}
      className="border-grid bg-rail flex flex-col gap-1 border-e p-1"
    >
      {TOOLS.map(({ id, name, key, edits }) => {
        const Icon = icons[id];
        return (
          <TooltipTrigger key={id} delay={500}>
            <ToggleButton
              id={id}
              aria-label={name}
              aria-keyshortcuts={key}
              isDisabled={edits && !canEdit}
              className="rounded-control text-ink hover:bg-grid selected:bg-accent selected:text-on-accent grid size-9 place-items-center disabled:opacity-40"
            >
              <Icon aria-hidden size={18} />
            </ToggleButton>
            <Tooltip
              placement="end"
              className="rounded-control bg-ink text-paper px-2 py-1 text-sm"
            >
              {name} ({key})
            </Tooltip>
          </TooltipTrigger>
        );
      })}
    </ToggleButtonGroup>
  );
}
