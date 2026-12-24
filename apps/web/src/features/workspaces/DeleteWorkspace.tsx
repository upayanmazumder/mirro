import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DialogTrigger } from "react-aria-components";
import { toUserMessage } from "../../api/errors";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { showToast } from "../../ui/Toasts";
import { TextField } from "../../ui/TextField";
import { workspaceQuery } from "./queries";
import { useLeave } from "./useLeave";

/** Deleting takes every board with it, so only the people who manage members see this section. */
export function DeleteWorkspace({ workspaceId }: { workspaceId: string }) {
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  if (!workspace.capabilities.includes("member.manage")) return null;
  return (
    <section
      aria-labelledby="delete-workspace-heading"
      className="flex flex-col items-start gap-4"
    >
      <h2 id="delete-workspace-heading" className="text-2xl">
        Delete workspace
      </h2>
      <p>
        This deletes the workspace and all its boards, comments and versions.
        You cannot undo this.
      </p>
      <DialogTrigger>
        <Button variant="danger">Delete workspace</Button>
        <Dialog title="Delete workspace">
          {({ close }) => (
            <DeleteWorkspaceForm
              workspaceId={workspaceId}
              name={workspace.name}
              close={close}
            />
          )}
        </Dialog>
      </DialogTrigger>
    </section>
  );
}

function DeleteWorkspaceForm({
  workspaceId,
  name,
  close,
}: {
  workspaceId: string;
  name: string;
  close: () => void;
}) {
  const [typed, setTyped] = useState("");
  const leave = useLeave(workspaceId);
  const remove = useMutation({
    ...mutations.deleteWorkspace(),
    onSuccess: async () => {
      showToast({ title: "Workspace deleted.", tone: "success" });
      await leave();
    },
  });
  const matches = typed.trim() === name;

  return (
    <Form
      label="Delete this workspace"
      errors={{}}
      onSubmit={() => {
        if (matches) remove.mutate({ path: { workspace_id: workspaceId } });
      }}
    >
      <p>
        You are about to delete <strong>{name}</strong>. You cannot undo this.
      </p>
      <TextField
        label="Type the workspace name to confirm"
        name="confirm"
        autoComplete="off"
        value={typed}
        onChange={setTyped}
      />
      <FormError message={remove.error ? toUserMessage(remove.error) : null} />
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onPress={close}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="danger"
          isDisabled={!matches}
          isPending={remove.isPending}
        >
          Delete workspace
        </Button>
      </div>
    </Form>
  );
}
