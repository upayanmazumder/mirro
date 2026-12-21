import {
  Circle,
  Hand,
  type LucideIcon,
  MousePointer2,
  Spline,
  Square,
  StickyNote,
  Type,
  Frame,
} from "lucide-react";
import { useState } from "react";
import {
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";

type Tool = {
  id: string;
  name: string;
  key: string;
  icon: LucideIcon;
  edits: boolean;
};

const tools: Tool[] = [
  { id: "select", name: "Select", key: "V", icon: MousePointer2, edits: false },
  {
    id: "sticky",
    name: "Sticky note",
    key: "S",
    icon: StickyNote,
    edits: true,
  },
  { id: "rect", name: "Rectangle", key: "R", icon: Square, edits: true },
  { id: "ellipse", name: "Ellipse", key: "O", icon: Circle, edits: true },
  { id: "text", name: "Text", key: "T", icon: Type, edits: true },
  { id: "connector", name: "Connector", key: "C", icon: Spline, edits: true },
  { id: "frame", name: "Frame", key: "F", icon: Frame, edits: true },
  { id: "pan", name: "Pan", key: "H", icon: Hand, edits: false },
];

export function ToolRail({ canEdit }: { canEdit: boolean }) {
  const [tool, setTool] = useState("select");
  return (
    <ToggleButtonGroup
      aria-label="Tools"
      orientation="vertical"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[tool]}
      onSelectionChange={(keys) => {
        const [next] = keys;
        if (typeof next === "string") setTool(next);
      }}
      className="border-grid bg-rail flex flex-col gap-1 border-e p-1"
    >
      {tools.map(({ id, name, key, icon: Icon, edits }) => (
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
      ))}
    </ToggleButtonGroup>
  );
}
