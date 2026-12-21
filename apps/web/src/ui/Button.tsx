import {
  Button as AriaButton,
  type ButtonProps as AriaButtonProps,
} from "react-aria-components";

type Variant = "primary" | "secondary" | "danger" | "quiet";

const variants: Record<Variant, string> = {
  primary: "bg-accent text-on-accent",
  secondary: "border border-grid bg-rail text-ink",
  danger: "bg-danger text-white",
  quiet: "text-ink hover:bg-grid",
};

export type ButtonProps = AriaButtonProps & { variant?: Variant };

export function Button({
  variant = "secondary",
  className,
  ...props
}: ButtonProps) {
  return (
    <AriaButton
      {...props}
      className={`rounded-control pending:opacity-70 inline-flex min-h-9 items-center justify-center gap-2 px-3 font-bold disabled:opacity-50 ${variants[variant]} ${typeof className === "string" ? className : ""}`}
    />
  );
}
