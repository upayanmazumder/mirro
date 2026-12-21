import type { ReactNode } from "react";
import { MenuTrigger } from "react-aria-components";
import { Button } from "./Button";
import { Menu, MenuItem } from "./Menu";
import { Popover } from "./Popover";

interface MenuButtonProps<K extends string> {
  /** The accessible name of the button. */
  label: string;
  children: ReactNode;
  items: readonly { id: K; name: string }[];
  onAction: (id: K) => void;
  isPending?: boolean;
}

export function MenuButton<K extends string>({
  label,
  children,
  items,
  onAction,
  isPending,
}: MenuButtonProps<K>) {
  return (
    <MenuTrigger>
      <Button aria-label={label} isPending={isPending}>
        {children}
      </Button>
      <Popover className="min-w-44">
        <Menu items={items} onAction={(key) => onAction(String(key) as K)}>
          {(item) => <MenuItem id={item.id}>{item.name}</MenuItem>}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
