import { useEffect, useRef, type ReactNode } from "react";
import { Form as AriaForm } from "react-aria-components";

type FormProps = {
  label: string;
  errors: Record<string, string>;
  onSubmit: (values: Record<string, string>) => void;
  children: ReactNode;
};

/** Shows field errors through React Aria and moves focus to the first invalid field. */
export function Form({ label, errors, onSubmit, children }: FormProps) {
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (Object.keys(errors).length === 0) return;
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  function submit(event: {
    preventDefault: () => void;
    currentTarget: HTMLFormElement;
  }) {
    event.preventDefault();
    const values: Record<string, string> = {};
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string") values[name] = value;
    }
    onSubmit(values);
  }

  return (
    <AriaForm
      ref={ref}
      aria-label={label}
      validationBehavior="aria"
      validationErrors={errors}
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      {children}
    </AriaForm>
  );
}
