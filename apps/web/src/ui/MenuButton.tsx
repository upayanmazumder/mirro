import type { ReactNode } from "react";
import { Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import { Button } from "./Button";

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
      <Popover className="rounded-control border-grid bg-rail min-w-40 border p-1 shadow-md">
        <Menu
          items={items}
          onAction={(key) => onAction(String(key) as K)}
          className="outline-none"
        >
          {(item) => (
            <MenuItem
              id={item.id}
              className="rounded-control text-ink data-[focused]:bg-grid cursor-default px-3 py-2 outline-none"
            >
              {item.name}
            </MenuItem>
          )}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
