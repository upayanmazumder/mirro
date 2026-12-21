import {
  Button,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
} from "react-aria-components";

type SelectFieldProps<T extends string> = {
  label: string;
  items: readonly { id: T; name: string }[];
  value: T;
  onChange: (value: T) => void;
  isDisabled?: boolean;
};

export function SelectField<T extends string>({
  label,
  items,
  value,
  onChange,
  isDisabled = false,
}: SelectFieldProps<T>) {
  return (
    <Select
      value={value}
      onChange={(key) => {
        onChange(key as T);
      }}
      isDisabled={isDisabled}
      className="flex flex-col gap-1"
    >
      <Label className="font-bold">{label}</Label>
      <Button className="rounded-control border-grid bg-rail min-h-9 border px-2 text-start disabled:opacity-50">
        <SelectValue />
      </Button>
      <Popover className="rounded-control border-grid bg-rail text-ink border p-1 shadow-lg">
        <ListBox items={items}>
          {(item) => (
            <ListBoxItem className="rounded-control focus:bg-grid selected:font-bold px-2 py-1">
              {item.name}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </Select>
  );
}
