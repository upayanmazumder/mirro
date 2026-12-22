import type { Ref } from "react";
import {
  Button as AriaButton,
  type ButtonProps as AriaButtonProps,
} from "react-aria-components";

type Variant = "primary" | "secondary" | "danger" | "quiet";
type Size = "md" | "sm";

const variants: Record<Variant, string> = {
  primary: "bg-accent text-on-accent hovered:bg-accent-hover",
  secondary: "border border-line bg-surface text-ink hovered:bg-paper",
  danger: "bg-danger text-on-accent hovered:opacity-90",
  quiet: "text-ink hovered:bg-line/60",
};

const sizes: Record<Size, { text: string; icon: string }> = {
  // Fingers need 44 px, so buttons grow on coarse pointers.
  md: {
    text: "min-h-10 px-4 pointer-coarse:min-h-11",
    icon: "size-10 pointer-coarse:size-11",
  },
  sm: {
    text: "min-h-8 px-3 text-sm pointer-coarse:min-h-11",
    icon: "size-8 pointer-coarse:size-11",
  },
};

export type ButtonProps = AriaButtonProps & {
  variant?: Variant;
  size?: Size;
  /** A square button that holds only an icon. It still needs an aria-label. */
  isIconOnly?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

export function Button({
  variant = "secondary",
  size = "md",
  isIconOnly = false,
  className,
  ...props
}: ButtonProps) {
  const shape = isIconOnly ? sizes[size].icon : sizes[size].text;
  return (
    <AriaButton
      {...props}
      className={`rounded-control pending:opacity-70 pressed:scale-[.98] inline-flex shrink-0 items-center justify-center gap-2 font-bold transition-[transform,background-color] duration-(--dur-fast) ease-out disabled:opacity-50 ${shape} ${variants[variant]} ${typeof className === "string" ? className : ""}`}
    />
  );
}
