import "./mo.css";

type LogoProps = {
  /** Height of the mark in px. */
  size?: number;
  /** Shows "Mirro" next to the mark. */
  wordmark?: boolean;
  /** Hides the mark from screen readers, for a control whose label already names Mo or Mirro. */
  decorative?: boolean;
};

/** The Mirro mark is Mo's head and neck on a tomato tile. */
export function Logo({
  size = 32,
  wordmark = false,
  decorative = false,
}: LogoProps) {
  return (
    <span className="logo">
      <svg
        className="logo-mark"
        viewBox="0 0 64 64"
        width={size}
        height={size}
        focusable="false"
        {...(wordmark || decorative
          ? { "aria-hidden": true }
          : { role: "img", "aria-label": "Mirro" })}
      >
        <rect className="logo-tile" width="64" height="64" rx="14" />
        <path className="mo-paper-flat" d="M26 31 L36 24 L54 64 L36 64 Z" />
        <path className="mo-shade-flat" d="M36 24 L54 64 L44 64 Z" />
        <path className="mo-paper-flat" d="M36 24 L26 31 L18 17 L30 11 Z" />
        <path className="mo-shade-flat" d="M30 11 L36 24 L26 31 Z" />
        <path className="logo-beak" d="M30 11 L18 17 L6 11 Z" />
        <circle className="logo-eye" cx="25" cy="20" r="2.4" />
      </svg>
      {wordmark && (
        <span className="logo-word" style={{ fontSize: size * 0.72 }}>
          Mirro
        </span>
      )}
    </span>
  );
}
