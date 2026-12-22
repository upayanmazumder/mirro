import type { Workspace } from "../../api/gen";

type Size = 24 | 32 | 40 | 48;

const fills: Record<Workspace["color"], string> = {
  tomato: "bg-tomato",
  butter: "bg-butter",
  mint: "bg-mint",
  sky: "bg-sky",
  lilac: "bg-lilac",
  sand: "bg-sand",
};

const sizes: Record<Size, string> = {
  24: "size-6 rounded-[6px] text-xs",
  32: "size-8 rounded-control text-sm",
  40: "size-10 rounded-control text-base",
  48: "size-12 rounded-card text-lg",
};

/** The first letters of the first two words, such as "MD" for "Mirro demo". */
function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
}

type WorkspaceIconProps = {
  workspace: Pick<Workspace, "name" | "icon" | "color">;
  size?: Size;
};

/**
 * The workspace's emoji, or its initials, on its color. The name always shows next to it, so it is decorative.
 * The fills are light paper colors in every theme, so the initials use the fixed dark ink.
 */
export function WorkspaceIcon({ workspace, size = 40 }: WorkspaceIconProps) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center font-bold text-[#1f1b16] ${fills[workspace.color]} ${sizes[size]}`}
    >
      {workspace.icon ?? initials(workspace.name)}
    </span>
  );
}
