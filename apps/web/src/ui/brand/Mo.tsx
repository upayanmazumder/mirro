import "./mo.css";

export type MoPose =
  "idle" | "flap" | "fly" | "land" | "think" | "sleep" | "oops" | "cheer";

type MoProps = {
  pose: MoPose;
  /** Width in px. The drawing is 4:3. */
  size?: number;
  /** Names the drawing for screen readers. Without it the drawing is decorative. */
  label?: string;
};

const THINK_DOTS = [
  { cx: 17, cy: 21 },
  { cx: 23, cy: 16 },
  { cx: 29, cy: 11 },
];

/**
 * Mo, the Mirro paper crane. Flat facets only, so every part is one polygon.
 * The master drawing is design/brand/mo.json and the og.svg master repeats it.
 */
export function Mo({ pose, size = 96, label }: MoProps) {
  return (
    <svg
      className={`mo mo-${pose}`}
      viewBox="0 0 160 120"
      width={size}
      height={(size * 3) / 4}
      focusable="false"
      {...(label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true })}
    >
      <g className="mo-all">
        <g className="mo-wing-r" strokeWidth="1.8">
          <path className="mo-shade" d="M92 62 L132 14 L120 50 L106 68 Z" />
          <path className="mo-fold" strokeWidth="1.1" d="M132 14 L100 66" />
        </g>
        <path
          className="mo-tail mo-shade"
          strokeWidth="1.8"
          d="M102 70 L142 38 L140 48 L108 78 Z"
        />
        <g className="mo-body" strokeWidth="1.8">
          <path className="mo-paper" d="M52 76 L82 56 L112 76 L80 94 Z" />
          <path className="mo-shade" d="M52 76 L112 76 L80 94 Z" />
          <path className="mo-fold" strokeWidth="1.1" d="M80 76 L80 94" />
        </g>
        <g className="mo-neck" strokeWidth="1.8">
          <path className="mo-paper" d="M54 80 L22 48 L34 39 L70 66 Z" />
          <path className="mo-fold" strokeWidth="1.1" d="M62 73 L28 43.5" />
          <g className="mo-head">
            <path className="mo-paper" d="M34 39 L22 48 L14 33 L25 27 Z" />
            <path className="mo-beak" d="M14 33 L25 27 L3 27 Z" />
            {pose === "sleep" ? (
              <path
                className="mo-eye mo-eye-closed"
                strokeWidth="1.8"
                d="M22 37.5 L26 37.5"
              />
            ) : (
              <circle className="mo-eye" cx="24" cy="37" r="2.5" />
            )}
          </g>
        </g>
        <g className="mo-wing-l" strokeWidth="1.8">
          <path className="mo-paper" d="M66 66 L38 18 L80 40 L96 62 Z" />
          <path className="mo-fold" strokeWidth="1.1" d="M38 18 L80 60" />
        </g>
        {pose === "think" &&
          THINK_DOTS.map((dot) => (
            <circle
              key={dot.cx}
              className="mo-dot"
              cx={dot.cx}
              cy={dot.cy}
              r="1.5"
            />
          ))}
      </g>
    </svg>
  );
}
