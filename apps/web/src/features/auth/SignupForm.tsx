import { mutations } from "../../api/mutations";
import { zSignupBody } from "../../api/gen/zod.gen";
import { Button } from "../../ui/Button";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { useAuthForm } from "./useAuthForm";

export function SignupForm({ next }: { next: string }) {
  const { submit, fieldErrors, formError, isPending } = useAuthForm(
    zSignupBody,
    mutations.signup(),
    next,
  );
  return (
    <Form label="Create an account" errors={fieldErrors} onSubmit={submit}>
      <TextField label="Name" name="name" autoComplete="name" isRequired />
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
        autoComplete="new-password"
        description="Use 10 to 128 characters."
        isRequired
      />
      <FormError message={formError} />
      <Button type="submit" variant="primary" isPending={isPending}>
        Create account
      </Button>
    </Form>
  );
}
