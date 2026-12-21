import {
  FieldError,
  Input,
  Label,
  Text,
  TextField as AriaTextField,
  type TextFieldProps as AriaTextFieldProps,
} from "react-aria-components";

export type TextFieldProps = AriaTextFieldProps & {
  label: string;
  description?: string;
};

export function TextField({ label, description, ...props }: TextFieldProps) {
  return (
    <AriaTextField {...props} className="flex flex-col gap-1">
      <Label className="font-bold">{label}</Label>
      <Input className="min-h-9 rounded-control border border-grid bg-rail px-2 text-ink invalid:border-danger" />
      {description ? (
        <Text slot="description" className="text-sm">
          {description}
        </Text>
      ) : null}
      <FieldError className="text-sm text-danger" />
    </AriaTextField>
  );
}
