import { Button, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from "react-aria-components";

type SelectFieldProps<T extends string> = {
  label: string;
  items: readonly { id: T; name: string }[];
  value: T;
  onChange: (value: T) => void;
  isDisabled?: boolean;
};

export function SelectField<T extends string>({ label, items, value, onChange, isDisabled = false }: SelectFieldProps<T>) {
  return (
    <Select
      selectedKey={value}
      onSelectionChange={(key) => onChange(key as T)}
      isDisabled={isDisabled}
      className="flex flex-col gap-1"
    >
      <Label className="font-bold">{label}</Label>
      <Button className="min-h-9 rounded-control border border-grid bg-rail px-2 text-start disabled:opacity-50">
        <SelectValue />
      </Button>
      <Popover className="rounded-control border border-grid bg-rail p-1 text-ink shadow-lg">
        <ListBox items={items}>
          {(item) => <ListBoxItem className="rounded-control px-2 py-1 focus:bg-grid selected:font-bold">{item.name}</ListBoxItem>}
        </ListBox>
      </Popover>
    </Select>
  );
}
