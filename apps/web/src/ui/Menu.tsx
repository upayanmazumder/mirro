import { Check, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import {
  Header,
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  MenuSection as AriaMenuSection,
  SubmenuTrigger as AriaSubmenuTrigger,
  type MenuItemProps as AriaMenuItemProps,
  type MenuProps as AriaMenuProps,
  type MenuSectionProps as AriaMenuSectionProps,
} from "react-aria-components";
import { Popover } from "./Popover";

export function Menu<T extends object>(
  props: Omit<AriaMenuProps<T>, "className">,
) {
  return <AriaMenu {...props} className="flex flex-col p-1 outline-none" />;
}

type MenuItemProps<T> = Omit<AriaMenuItemProps<T>, "className" | "children"> & {
  children: ReactNode;
  /**
   * Where a chosen item shows its check. "end" keeps the icon and text aligned with the other rows,
   * so use it for a lone toggle among plain items.
   */
  checkAt?: "start" | "end";
};

/** A menu row. Items in a selectable section show a check when chosen, and a submenu row shows an arrow. */
export function MenuItem<T extends object>({
  children,
  textValue,
  checkAt = "start",
  ...props
}: MenuItemProps<T>) {
  return (
    <AriaMenuItem
      {...props}
      textValue={
        textValue ?? (typeof children === "string" ? children : undefined)
      }
      className="rounded-control text-ink focused:bg-line/60 open:bg-line/60 focus-visible:ring-accent flex min-h-10 items-center gap-2 px-3 outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-50 pointer-coarse:min-h-11"
    >
      {({ isSelected, selectionMode, hasSubmenu }) => (
        <>
          {selectionMode === "none" || checkAt === "end" ? null : (
            <span className="grid size-4 shrink-0 place-items-center">
              {isSelected ? <Check aria-hidden size={16} /> : null}
            </span>
          )}
          <span className="flex flex-1 items-center gap-2">{children}</span>
          {selectionMode !== "none" && checkAt === "end" ? (
            <span className="grid size-4 shrink-0 place-items-center">
              {isSelected ? <Check aria-hidden size={16} /> : null}
            </span>
          ) : null}
          {hasSubmenu ? (
            <ChevronRight aria-hidden size={16} className="text-muted" />
          ) : null}
        </>
      )}
    </AriaMenuItem>
  );
}

type MenuSectionProps<T> = Omit<
  AriaMenuSectionProps<T>,
  "className" | "children"
> & {
  /** A visible name for the group. Without it the section shows only a divider above it. */
  title?: string;
  children: ReactNode;
};

export function MenuSection<T extends object>({
  title,
  children,
  ...props
}: MenuSectionProps<T>) {
  return (
    <AriaMenuSection
      {...props}
      className="border-line not-first:mt-1 not-first:border-t not-first:pt-1"
    >
      {title === undefined ? null : (
        <Header className="text-muted px-3 py-1 text-sm">{title}</Header>
      )}
      {children}
    </AriaMenuSection>
  );
}

type SubmenuTriggerProps = {
  /** The row that opens the submenu. */
  label: ReactNode;
  textValue?: string;
  children: ReactNode;
};

/** A row that opens a second menu beside it, such as Theme with its choices. */
export function SubmenuTrigger({
  label,
  textValue,
  children,
}: SubmenuTriggerProps) {
  return (
    <AriaSubmenuTrigger>
      <MenuItem textValue={textValue}>{label}</MenuItem>
      <Popover offset={-4} className="min-w-44">
        <Menu>{children}</Menu>
      </Popover>
    </AriaSubmenuTrigger>
  );
}
