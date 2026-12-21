import { templates } from "@mirro/board-model";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { issueFieldErrors, type FieldErrors } from "../../api/errors";
import type { CreateBoardInput } from "../../api/gen";
import { zCreateBoardBody } from "../../api/gen/zod.gen";
import { listBoardsInfiniteQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Form } from "../../ui/Form";
import { SelectField } from "../../ui/SelectField";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";

type Template = NonNullable<CreateBoardInput["template"]> | "blank";

/** The catalog in board-model lists the templates, so the form never drifts from the API. */
const choices: { id: Template; name: string }[] = [
  { id: "blank", name: "Blank board" },
  ...templates.map(({ id, name }) => ({ id, name })),
];

export function CreateBoardForm({ workspaceId }: { workspaceId: string }) {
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
      <div className="flex flex-wrap items-start gap-3">
        <TextField
          label="Board name"
          name="name"
          autoComplete="off"
          isRequired
        />
        <SelectField
          label="Template"
          items={choices}
          value={template}
          onChange={setTemplate}
        />
      </div>
      <FormError
        message={
          create.error && Object.keys(create.error.fieldErrors).length === 0
            ? create.error.message
            : null
        }
      />
      <Button type="submit" variant="primary" isPending={create.isPending}>
        Create board
      </Button>
    </Form>
  );
}
