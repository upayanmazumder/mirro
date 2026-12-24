import type { ReactNode } from "react";
import {
  Tooltip as AriaTooltip,
  TooltipTrigger,
  type TooltipProps as AriaTooltipProps,
} from "react-aria-components";
import { Kbd } from "./Kbd";

type TooltipProps = {
  /** Usually the same words as the control's accessible name. */
  label: string;
  /** The key that does the same thing, shown after the label. */
  shortcut?: string;
  placement?: AriaTooltipProps["placement"];
  /** One focusable React Aria control, such as a Button or ToggleButton. */
  children: ReactNode;
};

export function Tooltip({
  label,
  shortcut,
  placement = "top",
  children,
}: TooltipProps) {
  return (
    <TooltipTrigger delay={500} closeDelay={0}>
      {children}
      <AriaTooltip
        placement={placement}
        offset={8}
        className="rounded-control bg-ink text-surface shadow-float motion-fade flex items-center gap-1.5 px-2 py-1 text-sm"
      >
        {label}
        {shortcut === undefined ? null : (
          <span className="touch:hidden flex items-center gap-1.5">
            <span aria-hidden>·</span>
            <Kbd>{shortcut}</Kbd>
          </span>
        )}
      </AriaTooltip>
    </TooltipTrigger>
  );
}
