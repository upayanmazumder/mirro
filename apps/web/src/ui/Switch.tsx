import { SwitchButton, SwitchField } from "react-aria-components";

type SwitchProps = {
  label: string;
  isSelected: boolean;
  onChange: (isSelected: boolean) => void;
  isDisabled?: boolean;
};

export function Switch({
  label,
  isSelected,
  onChange,
  isDisabled,
}: SwitchProps) {
  return (
    <SwitchField
      isSelected={isSelected}
      onChange={onChange}
      isDisabled={isDisabled}
      className="disabled:opacity-50"
    >
      <SwitchButton className="group flex cursor-default items-center gap-2">
        <span className="bg-grid group-selected:bg-accent flex h-5 w-9 items-center rounded-full p-0.5">
          <span className="bg-rail group-selected:translate-x-4 h-4 w-4 rounded-full transition-transform" />
        </span>
        {label}
      </SwitchButton>
    </SwitchField>
  );
}
