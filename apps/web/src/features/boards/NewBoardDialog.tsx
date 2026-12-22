import { templates } from "@mirro/board-model";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import {
  DialogTrigger,
  Label,
  RadioButton,
  RadioField,
  RadioGroup,
} from "react-aria-components";
import { issueFieldErrors, type FieldErrors } from "../../api/errors";
import type { CreateBoardInput } from "../../api/gen";
import { listBoardsInfiniteQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { zCreateBoardBody } from "../../api/gen/zod.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { BoardThumbnail, templateObjects } from "../canvas/BoardThumbnail";

type Template = NonNullable<CreateBoardInput["template"]> | "blank";

/** The catalog in board-model lists the templates, so the gallery never drifts from the API. */
const choices = [
  { id: "blank" as Template, name: "Blank", objects: [] },
  ...templates.map((template) => ({
    id: template.id,
    name: template.name,
    objects: templateObjects(template),
  })),
];

type NewBoardDialogProps = {
  workspaceId: string;
  /** Set both when something other than a DialogTrigger opens the dialog, such as the command palette. */
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
};

export function NewBoardDialog({
  workspaceId,
  isOpen,
  onOpenChange,
}: NewBoardDialogProps) {
  return (
    <Dialog
      title="New board"
      size="lg"
      isOpen={isOpen}
      onOpenChange={onOpenChange}
    >
      {({ close }) => <NewBoardForm workspaceId={workspaceId} close={close} />}
    </Dialog>
  );
}

export function NewBoardButton({ workspaceId }: { workspaceId: string }) {
  return (
    <DialogTrigger>
      <Button variant="primary">
        <Plus aria-hidden size={18} />
        New board
      </Button>
      <NewBoardDialog workspaceId={workspaceId} />
    </DialogTrigger>
  );
}

function NewBoardForm({
  workspaceId,
  close,
}: {
  workspaceId: string;
  close: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [template, setTemplate] = useState<Template>("blank");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const create = useMutation({
    ...mutations.createBoard(),
    onSuccess: async (board) => {
      await queryClient.invalidateQueries({
        queryKey: listBoardsInfiniteQueryKey({
          path: { workspace_id: workspaceId },
        }),
      });
      await navigate({ to: "/b/$boardId", params: { boardId: board.id } });
    },
    onError: (error) => setFieldErrors(error.fieldErrors),
  });

  function submit(values: Record<string, string>) {
    const parsed = zCreateBoardBody.safeParse({
      name: values.name,
      template: template === "blank" ? undefined : template,
    });
    if (!parsed.success) {
      setFieldErrors(issueFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    create.mutate({ path: { workspace_id: workspaceId }, body: parsed.data });
  }

  return (
    <Form label="Create a board" errors={fieldErrors} onSubmit={submit}>
      <TextField label="Board name" name="name" autoComplete="off" isRequired />
      <RadioGroup
        value={template}
        onChange={(value) => setTemplate(value as Template)}
        className="flex flex-col gap-1.5"
      >
        <Label className="font-bold">Template</Label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {choices.map((choice) => (
            <RadioField key={choice.id} value={choice.id} className="flex">
              <RadioButton className="rounded-card border-line bg-raised hovered:border-muted selected:border-accent selected:ring-accent focus-visible:ring-accent selected:ring-1 flex flex-1 cursor-default flex-col gap-2 border p-2 outline-none focus-visible:ring-2">
                <span className="rounded-control bg-paper grid place-items-center overflow-hidden bg-[radial-gradient(var(--color-dot)_1px,transparent_1.2px)] bg-size-[10px_10px] py-1">
                  <BoardThumbnail
                    objects={choice.objects}
                    width={120}
                    height={75}
                  />
                </span>
                <span className="px-1 text-sm font-bold">{choice.name}</span>
              </RadioButton>
            </RadioField>
          ))}
        </div>
      </RadioGroup>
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
          Create board
        </Button>
      </div>
    </Form>
  );
}
