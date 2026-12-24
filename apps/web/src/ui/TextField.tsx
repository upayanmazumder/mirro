import type { ReactNode, Ref } from "react";
import {
  FieldError,
  Input,
  Label,
  Text,
  TextField as AriaTextField,
  type TextFieldProps as AriaTextFieldProps,
} from "react-aria-components";

/** The look of every text input, so search, mention, and comment fields match the forms. */
export const inputClass =
  "rounded-control border-line bg-raised text-ink placeholder:text-muted hovered:border-muted invalid:border-danger border px-3 transition-colors duration-(--dur-fast)";

export type TextFieldProps = AriaTextFieldProps & {
  label: string;
  description?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** A control drawn inside the right edge of the input, such as a show button. */
  trailing?: ReactNode;
};

export function TextField({
  label,
  description,
  inputRef,
  trailing,
  ...props
}: TextFieldProps) {
  return (
    <AriaTextField {...props} className="flex flex-col gap-1.5">
      <Label className="font-bold">{label}</Label>
      {trailing ? (
        <div className="relative flex">
          <Input
            ref={inputRef}
            className={`${inputClass} min-h-11 w-full pr-12`}
          />
          <div className="absolute inset-y-0 right-0 flex items-center pr-1">
            {trailing}
          </div>
        </div>
      ) : (
        <Input ref={inputRef} className={`${inputClass} min-h-11`} />
      )}
      {description ? (
        <Text slot="description" className="text-muted text-sm">
          {description}
        </Text>
      ) : null}
      <FieldError className="text-danger text-sm" />
    </AriaTextField>
  );
}
