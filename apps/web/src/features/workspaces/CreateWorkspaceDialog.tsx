import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import { DialogTrigger } from "react-aria-components";
import { issueFieldErrors, type FieldErrors } from "../../api/errors";
import { zCreateWorkspaceBody } from "../../api/gen/zod.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { workspacesQuery } from "./queries";

type CreateWorkspaceDialogProps = {
  /** Set both when a menu item opens the dialog. Inside a DialogTrigger, leave both out. */
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
};

export function CreateWorkspaceDialog({
  isOpen,
  onOpenChange,
}: CreateWorkspaceDialogProps) {
  return (
    <Dialog title="New workspace" isOpen={isOpen} onOpenChange={onOpenChange}>
      {({ close }) => <CreateWorkspaceForm close={close} />}
    </Dialog>
  );
}

/** Opens the new workspace dialog. */
export function NewWorkspaceButton({
  variant = "quiet",
}: {
  variant?: "primary" | "quiet";
}) {
  return (
    <DialogTrigger>
      <Button variant={variant}>
        <Plus aria-hidden size={18} />
        New workspace
      </Button>
      <CreateWorkspaceDialog />
    </DialogTrigger>
  );
}

function CreateWorkspaceForm({ close }: { close: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const create = useMutation({
    ...mutations.createWorkspace(),
    onSuccess: async (workspace) => {
      await queryClient.invalidateQueries({
        queryKey: workspacesQuery().queryKey,
      });
      // The header stays on the page during a move between workspaces, so the dialog closes itself.
      close();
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
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onPress={close}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" isPending={create.isPending}>
          Create workspace
        </Button>
      </div>
    </Form>
  );
}
