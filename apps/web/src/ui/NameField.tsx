import { useEffect, useState } from "react";
import { Input, Label, TextField } from "react-aria-components";
import { debounce } from "../lib/timing";

type NameFieldProps = {
  label: string;
  value: string;
  isDisabled: boolean;
  onSave: (name: string) => void;
  /** Replaces the default type style of the input, such as a heading font for a page title. */
  inputClassName?: string;
};

/** Saves 500 ms after typing stops, and at once on blur or Enter. */
export function NameField({
  label,
  value,
  isDisabled,
  onSave,
  inputClassName = "text-lg font-bold",
}: NameFieldProps) {
  const [draft, setDraft] = useState(value);
  // Each keystroke passes a commit that holds the current props, so the debounced call never sees stale props.
  const [save] = useState(() =>
    debounce(500, (commit: () => void) => commit()),
  );
  useEffect(() => () => save.flush(), [save]);

  function change(next: string) {
    setDraft(next);
    save(() => {
      const trimmed = next.trim();
      if (trimmed && trimmed !== value) onSave(trimmed);
    });
  }

  return (
    <TextField
      value={draft}
      isDisabled={isDisabled}
      onChange={change}
      onBlur={() => save.flush()}
      onKeyDown={(event) => {
        if (event.key === "Enter") save.flush();
      }}
      maxLength={200}
      className="flex min-w-0 items-center gap-2"
    >
      <Label className="sr-only">{label}</Label>
      <Input
        className={`rounded-control hover:bg-paper min-w-0 bg-transparent px-1 disabled:hover:bg-transparent ${inputClassName}`}
      />
    </TextField>
  );
}
