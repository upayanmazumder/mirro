import { useRef, type ReactNode } from "react";
import type { PopoverProps } from "react-aria-components";
import { Popover } from "../../ui/Popover";

type PointPopoverProps = {
  /** The point in the canvas element, in screen pixels from its top left corner. */
  x: number;
  y: number;
  isOpen: boolean;
  onClose: () => void;
  placement?: PopoverProps["placement"];
  className?: string;
  children: ReactNode;
};

/**
 * A popover that opens at a point instead of at a button, such as where the pointer was.
 * An invisible 1 px box at the point serves as its trigger.
 */
export function PointPopover({
  x,
  y,
  isOpen,
  onClose,
  placement = "bottom start",
  className,
  children,
}: PointPopoverProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <>
      <span
        ref={anchor}
        aria-hidden
        className="pointer-events-none absolute size-px"
        style={{ left: x, top: y }}
      />
      <Popover
        triggerRef={anchor}
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        placement={placement}
        offset={2}
        className={className}
      >
        {children}
      </Popover>
    </>
  );
}
