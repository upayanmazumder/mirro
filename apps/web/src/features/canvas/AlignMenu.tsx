import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  type LucideIcon,
} from "lucide-react";
import { MenuTrigger } from "react-aria-components";
import type * as Y from "yjs";
import { Button } from "../../ui/Button";
import { Menu, MenuItem } from "../../ui/Menu";
import { Popover } from "../../ui/Popover";
import { Tooltip } from "../../ui/Tooltip";
import { align, distribute, type AlignEdge } from "./align";
import type { Scene } from "./scene";

type Arrange =
  { kind: "align"; edge: AlignEdge } | { kind: "spread"; axis: "x" | "y" };

const ITEMS: { name: string; icon: LucideIcon; arrange: Arrange }[] = [
  {
    name: "Align left",
    icon: AlignStartVertical,
    arrange: { kind: "align", edge: "left" },
  },
  {
    name: "Align center",
    icon: AlignCenterVertical,
    arrange: { kind: "align", edge: "hcenter" },
  },
  {
    name: "Align right",
    icon: AlignEndVertical,
    arrange: { kind: "align", edge: "right" },
  },
  {
    name: "Align top",
    icon: AlignStartHorizontal,
    arrange: { kind: "align", edge: "top" },
  },
  {
    name: "Align middle",
    icon: AlignCenterHorizontal,
    arrange: { kind: "align", edge: "vcenter" },
  },
  {
    name: "Align bottom",
    icon: AlignEndHorizontal,
    arrange: { kind: "align", edge: "bottom" },
  },
  {
    name: "Spread out horizontally",
    icon: AlignHorizontalDistributeCenter,
    arrange: { kind: "spread", axis: "x" },
  },
  {
    name: "Spread out vertically",
    icon: AlignVerticalDistributeCenter,
    arrange: { kind: "spread", axis: "y" },
  },
];

interface AlignMenuProps {
  doc: Y.Doc;
  scene: Scene;
  selection: readonly string[];
  /** How many selected objects can move. Spreading needs three. */
  movable: number;
}

/** The Align button of the selection toolbar and its menu of edges and spreads. */
export function AlignMenu({ doc, scene, selection, movable }: AlignMenuProps) {
  return (
    <MenuTrigger>
      <Tooltip label="Align">
        <Button variant="quiet" size="sm" isIconOnly aria-label="Align">
          <AlignStartHorizontal aria-hidden size={16} />
        </Button>
      </Tooltip>
      <Popover placement="bottom" className="min-w-56">
        <Menu
          disabledKeys={
            movable < 3
              ? ["Spread out horizontally", "Spread out vertically"]
              : []
          }
          onAction={(key) => {
            const arrange = ITEMS.find((item) => item.name === key)?.arrange;
            if (arrange?.kind === "align")
              align(doc, scene, selection, arrange.edge);
            else if (arrange?.kind === "spread")
              distribute(doc, scene, selection, arrange.axis);
          }}
        >
          {ITEMS.map(({ name, icon: Icon }) => (
            <MenuItem key={name} id={name} textValue={name}>
              <Icon aria-hidden size={16} className="text-muted" />
              {name}
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
