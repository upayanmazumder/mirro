import { mutations } from "../../api/mutations";
import { zSignupBody } from "../../api/gen/zod.gen";
import { Button } from "../../ui/Button";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { PasswordField } from "../../ui/PasswordField";
import { TextField } from "../../ui/TextField";
import { useAuthForm } from "./useAuthForm";
import { welcomeTarget } from "./welcomeTarget";

export function SignupForm({ next }: { next: string }) {
  const { submit, fieldErrors, formError, isPending } = useAuthForm(
    zSignupBody,
    mutations.signup(),
    next,
    // A link the person came from, such as an invite, wins over the welcome board.
    async (target) => (target === "/" ? welcomeTarget() : target),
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
      <PasswordField
        label="Password"
        name="password"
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
