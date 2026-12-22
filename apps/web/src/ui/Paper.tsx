import type { CSSProperties, ReactNode } from "react";

/** The dot grid of the board, drawn with CSS so drawings of a board match the canvas. */
const DOTS: CSSProperties = {
  backgroundImage: "radial-gradient(var(--color-dot) 1.2px, transparent 1.3px)",
  backgroundSize: "18px 18px",
};

export type PaperFill = "butter" | "tomato" | "mint" | "sky" | "lilac" | "sand";

export const PAPER_FILLS: Record<PaperFill, string> = {
  butter: "bg-butter",
  tomato: "bg-tomato",
  mint: "bg-mint",
  sky: "bg-sky",
  lilac: "bg-lilac",
  sand: "bg-sand",
};

/** A piece of board with its dot grid, for drawings of the app. */
export function PaperBoard({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      style={DOTS}
      className={`bg-paper relative overflow-hidden ${className}`}
    >
      {children}
    </div>
  );
}

/** A drawn sticky note. The paper colors stay light in every theme, so the text stays dark. */
export function StickyNote({
  fill = "butter",
  className = "",
  children,
}: {
  fill?: PaperFill;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-sticky shadow-paper absolute flex items-center justify-center p-2 text-center leading-tight text-[#1f1b16] ${PAPER_FILLS[fill]} ${className}`}
    >
      {children}
    </div>
  );
}
