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
        <span className="bg-muted group-selected:bg-accent flex h-6 w-10 items-center rounded-full p-0.5 transition-colors duration-(--dur-fast)">
          <span className="bg-surface group-selected:translate-x-4 size-5 rounded-full transition-transform duration-(--dur-fast) ease-out" />
        </span>
        {label}
      </SwitchButton>
    </SwitchField>
  );
}
