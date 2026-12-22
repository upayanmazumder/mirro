import { ChevronDown } from "lucide-react";
import {
  Button,
  Label,
  ListBox,
  ListBoxItem,
  Select,
  SelectValue,
} from "react-aria-components";
import { Popover } from "./Popover";

type SelectFieldProps<T extends string> = {
  label: string;
  items: readonly { id: T; name: string }[];
  value: T;
  onChange: (value: T) => void;
  isDisabled?: boolean;
  /** Keeps the label for screen readers only, for a select in a row that already names its person. */
  hideLabel?: boolean;
  className?: string;
};

export function SelectField<T extends string>({
  label,
  items,
  value,
  onChange,
  isDisabled = false,
  hideLabel = false,
  className = "",
}: SelectFieldProps<T>) {
  return (
    <Select
      value={value}
      onChange={(key) => {
        onChange(key as T);
      }}
      isDisabled={isDisabled}
      className={`flex flex-col gap-1.5 ${className}`}
    >
      <Label className={hideLabel ? "sr-only" : "font-bold"}>{label}</Label>
      <Button className="rounded-control border-line bg-raised text-ink hovered:border-muted flex min-h-11 items-center justify-between gap-2 border px-3 text-start disabled:opacity-50">
        <SelectValue />
        <ChevronDown aria-hidden size={16} className="text-muted" />
      </Button>
      <Popover className="min-w-(--trigger-width)">
        <ListBox items={items} className="p-1 outline-none">
          {(item) => (
            <ListBoxItem className="rounded-control focused:bg-line/60 focus-visible:ring-accent selected:font-bold flex min-h-10 cursor-default items-center px-3 outline-none focus-visible:ring-2 focus-visible:ring-inset">
              {item.name}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </Select>
  );
}
