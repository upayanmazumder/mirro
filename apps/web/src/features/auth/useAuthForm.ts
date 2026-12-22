import type { UseMutationOptions } from "@tanstack/react-query";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod/mini";
import {
  issueFieldErrors,
  type ApiError,
  type FieldErrors,
} from "../../api/errors";
import type { Session } from "../../api/gen";
import { session } from "./session";

type AuthMutation<TBody> = UseMutationOptions<
  Session,
  ApiError,
  { body: TBody }
>;

/** Shared submit flow for the sign-in and sign-up forms. */
export function useAuthForm<TBody>(
  schema: z.ZodMiniType<TBody>,
  options: AuthMutation<TBody>,
  next: string,
  /** Picks the page after sign-in. It replaces `next` only when this returns a path. */
  landing?: (next: string) => Promise<string>,
) {
  const navigate = useNavigate();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const mutation = useMutation({
    ...options,
    onSuccess: async (data) => {
      session.signIn(data);
      await navigate({
        href: landing === undefined ? next : await landing(next),
      });
    },
    onError: (error) => {
      setFieldErrors(error.fieldErrors);
      setFormError(
        Object.keys(error.fieldErrors).length > 0 ? null : error.message,
      );
    },
  });

  function submit(values: Record<string, string>) {
    const parsed = z.safeParse(schema, values);
    setFormError(null);
    if (!parsed.success) {
      setFieldErrors(issueFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    mutation.mutate({ body: parsed.data });
  }

  return { submit, fieldErrors, formError, isPending: mutation.isPending };
}
