import {
  Popover as AriaPopover,
  type PopoverProps as AriaPopoverProps,
} from "react-aria-components";

type PopoverProps = Omit<AriaPopoverProps, "className"> & {
  className?: string;
};

/** A floating card for menus, lists, and small forms. It sits on top of the page in every theme. */
export function Popover({
  className = "",
  offset = 6,
  ...props
}: PopoverProps) {
  return (
    <AriaPopover
      {...props}
      offset={offset}
      className={`rounded-card border-line bg-surface text-ink shadow-float motion-pop max-h-[min(var(--visual-viewport-height),24rem)] overflow-auto border outline-none ${className}`}
    />
  );
}
