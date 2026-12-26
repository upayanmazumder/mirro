import { Eye, EyeOff } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "./Button";
import { TextField, type TextFieldProps } from "./TextField";

type PasswordFieldProps = Omit<
  TextFieldProps,
  "type" | "trailing" | "inputRef"
>;

/** A password input with a button that shows or hides the text. */
export function PasswordField(props: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Some browsers move the caret when the input type changes, so the effect puts it back.
  const caret = useRef<[number | null, number | null] | null>(null);

  useLayoutEffect(() => {
    const field = input.current;
    if (field && caret.current && document.activeElement === field) {
      field.setSelectionRange(...caret.current);
    }
    caret.current = null;
  }, [visible]);

  const label = visible ? "Hide password" : "Show password";
  return (
    <TextField
      {...props}
      type={visible ? "text" : "password"}
      inputRef={input}
      trailing={
        <Button
          variant="quiet"
          size="sm"
          isIconOnly
          aria-label={label}
          // The input keeps focus and the caret when a pointer presses the button.
          preventFocusOnPress
          onPress={() => {
            const field = input.current;
            caret.current = field
              ? [field.selectionStart, field.selectionEnd]
              : null;
            setVisible((value) => !value);
          }}
        >
          {visible ? (
            <EyeOff aria-hidden="true" size={20} />
          ) : (
            <Eye aria-hidden="true" size={20} />
          )}
        </Button>
      }
    />
  );
}
