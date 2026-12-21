import { useEffect, useRef, useState } from "react";
import { Input, Label, TextField } from "react-aria-components";
import { debounce } from "../lib/timing";

type NameFieldProps = {
  label: string;
  value: string;
  isDisabled: boolean;
  onSave: (name: string) => void;
};

/** Saves 500 ms after typing stops, and at once on blur or Enter. */
export function NameField({ label, value, isDisabled, onSave }: NameFieldProps) {
  const [draft, setDraft] = useState(value);
  const latest = useRef({ value, onSave });
  useEffect(() => {
    latest.current = { value, onSave };
  });
  const [save] = useState(() =>
    debounce(500, (name: string) => {
      const trimmed = name.trim();
      if (trimmed && trimmed !== latest.current.value) latest.current.onSave(trimmed);
    }),
  );
  useEffect(() => () => save.flush(), [save]);

  return (
    <TextField
      value={draft}
      isDisabled={isDisabled}
      onChange={(next) => {
        setDraft(next);
        save(next);
      }}
      onBlur={() => save.flush()}
      onKeyDown={(event) => {
        if (event.key === "Enter") save.flush();
      }}
      maxLength={200}
      className="flex min-w-0 items-center gap-2"
    >
      <Label className="sr-only">{label}</Label>
      <Input className="min-w-0 rounded-control bg-transparent px-1 text-lg font-bold hover:bg-grid disabled:hover:bg-transparent" />
    </TextField>
  );
}
