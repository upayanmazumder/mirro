import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { issueFieldErrors, type FieldErrors } from "../../api/errors";
import { zCreateWorkspaceBody } from "../../api/gen/zod.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { workspacesQuery } from "./queries";

export function CreateWorkspaceForm() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const create = useMutation({
    ...mutations.createWorkspace(),
    onSuccess: async (workspace) => {
      await queryClient.invalidateQueries({
        queryKey: workspacesQuery().queryKey,
      });
      await navigate({
        to: "/w/$workspaceId",
        params: { workspaceId: workspace.id },
      });
    },
    onError: (error) => setFieldErrors(error.fieldErrors),
  });

  function submit(values: Record<string, string>) {
    const parsed = zCreateWorkspaceBody.safeParse(values);
    if (!parsed.success) {
      setFieldErrors(issueFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    create.mutate({ body: parsed.data });
  }

  return (
    <Form label="Create a workspace" errors={fieldErrors} onSubmit={submit}>
      <TextField
        label="Workspace name"
        name="name"
        autoComplete="off"
        isRequired
      />
      <FormError
        message={
          create.error && Object.keys(create.error.fieldErrors).length === 0
            ? create.error.message
            : null
        }
      />
      <Button type="submit" variant="primary" isPending={create.isPending}>
        Create workspace
      </Button>
    </Form>
  );
}
