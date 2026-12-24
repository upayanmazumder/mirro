import { useEffect, useRef } from "react";
import { mutations } from "../../api/mutations";
import { zLoginBody } from "../../api/gen/zod.gen";
import { Button } from "../../ui/Button";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { PasswordField } from "../../ui/PasswordField";
import { TextField } from "../../ui/TextField";
import { useAuthForm } from "./useAuthForm";

/** The seeded demo editor. Its password is public, so anyone can try a filled board. */
const DEMO_EDITOR = {
  email: "editor@mirro.demo",
  password: "mirro-demo-2026",
};

type LoginFormProps = {
  next: string;
  /** Fills the fields with the demo account and focuses the submit button. */
  demo?: boolean;
};

export function LoginForm({ next, demo = false }: LoginFormProps) {
  const { submit, fieldErrors, formError, isPending } = useAuthForm(
    zLoginBody,
    mutations.login(),
    next,
  );
  const submitButton = useRef<HTMLButtonElement>(null);
  // The fields are already filled, so the next step is to press the button.
  useEffect(() => {
    if (demo) submitButton.current?.focus();
  }, [demo]);
  return (
    <Form label="Sign in" errors={fieldErrors} onSubmit={submit}>
      {demo ? (
        <p className="rounded-control bg-accent-soft px-3 py-2">
          This is a shared demo account.
        </p>
      ) : null}
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={demo ? DEMO_EDITOR.email : undefined}
        isRequired
      />
      <PasswordField
        label="Password"
        name="password"
        autoComplete="current-password"
        defaultValue={demo ? DEMO_EDITOR.password : undefined}
        isRequired
      />
      <FormError message={formError} />
      <Button
        type="submit"
        variant="primary"
        isPending={isPending}
        ref={submitButton}
        // RouteFocus moves focus here instead of to the heading after a navigation.
        data-autofocus={demo ? true : undefined}
      >
        Sign in
      </Button>
    </Form>
  );
}
