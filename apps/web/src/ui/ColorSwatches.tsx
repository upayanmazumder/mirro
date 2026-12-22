import {
  ColorSwatch,
  ColorSwatchPicker,
  ColorSwatchPickerItem,
} from "react-aria-components";

/** The sticky fills from the theme. Fills are paper colors, so they stay the same in dark mode. */
export const STICKY_FILLS = [
  { name: "Butter", hex: "#FFE38A" },
  { name: "Tomato", hex: "#FFB4A2" },
  { name: "Mint", hex: "#B6E8C8" },
  { name: "Sky", hex: "#B8D8FF" },
  { name: "Lilac", hex: "#D9C9FF" },
  { name: "Sand", hex: "#EADFC8" },
] as const;

// A transparent color matches no swatch, so a selection with mixed fills shows none chosen.
const NO_MATCH = "#00000000";

type ColorSwatchesProps = {
  label: string;
  /** The current fill as a hex string, or null when the selection has mixed fills. */
  value: string | null;
  /** Gets the chosen fill as an uppercase hex string, such as #FFE38A. */
  onChange: (hex: string) => void;
};

export function ColorSwatches({ label, value, onChange }: ColorSwatchesProps) {
  return (
    <ColorSwatchPicker
      aria-label={label}
      layout="stack"
      value={value ?? NO_MATCH}
      onChange={(color) => onChange(color.toString("hex"))}
      className="flex gap-1"
    >
      {STICKY_FILLS.map((fill) => (
        <ColorSwatchPickerItem
          key={fill.hex}
          color={fill.hex}
          className="selected:ring-2 selected:ring-ink focus-visible:ring-accent rounded-full p-0.5 outline-none focus-visible:ring-2"
        >
          <ColorSwatch
            colorName={fill.name}
            className="border-ink/15 size-6 rounded-full border"
          />
        </ColorSwatchPickerItem>
      ))}
    </ColorSwatchPicker>
  );
}
