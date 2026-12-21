import { mutations } from "../../api/mutations";
import { zLoginBody } from "../../api/gen/zod.gen";
import { Button } from "../../ui/Button";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { useAuthForm } from "./useAuthForm";

export function LoginForm({ next }: { next: string }) {
  const { submit, fieldErrors, formError, isPending } = useAuthForm(
    zLoginBody,
    mutations.login(),
    next,
  );
  return (
    <Form label="Sign in" errors={fieldErrors} onSubmit={submit}>
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        isRequired
      />
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        isRequired
      />
      <FormError message={formError} />
      <Button type="submit" variant="primary" isPending={isPending}>
        Sign in
      </Button>
    </Form>
  );
}
