import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { MenuTrigger } from "react-aria-components";
import { issueFieldErrors, type FieldErrors } from "../../api/errors";
import type { Board } from "../../api/gen";
import { listBoardsInfiniteQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { zUpdateBoardBody } from "../../api/gen/zod.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { Menu, MenuItem } from "../../ui/Menu";
import { Popover } from "../../ui/Popover";
import { TextField } from "../../ui/TextField";
import { boardQuery } from "./queries";

type BoardCardMenuProps = {
  board: Board;
  onDelete: (board: Board) => void;
};

export function BoardCardMenu({ board, onDelete }: BoardCardMenuProps) {
  const navigate = useNavigate();
  const [renaming, setRenaming] = useState(false);
  const canRename = board.capabilities.includes("board.rename");
  const canDelete = board.capabilities.includes("board.delete");

  return (
    <>
      <MenuTrigger>
        <Button
          variant="quiet"
          size="sm"
          isIconOnly
          aria-label={`Options for ${board.name}`}
        >
          <Ellipsis aria-hidden size={18} />
        </Button>
        <Popover placement="bottom end" className="min-w-44">
          <Menu
            onAction={(key) => {
              if (key === "open")
                void navigate({
                  to: "/b/$boardId",
                  params: { boardId: board.id },
                });
              else if (key === "rename") setRenaming(true);
              else onDelete(board);
            }}
          >
            <MenuItem id="open">Open</MenuItem>
            {canRename ? <MenuItem id="rename">Rename</MenuItem> : null}
            {canDelete ? <MenuItem id="delete">Delete board</MenuItem> : null}
          </Menu>
        </Popover>
      </MenuTrigger>
      {canRename ? (
        <Dialog
          title="Rename board"
          isOpen={renaming}
          onOpenChange={setRenaming}
        >
          {({ close }) => <RenameForm board={board} close={close} />}
        </Dialog>
      ) : null}
    </>
  );
}

function RenameForm({ board, close }: { board: Board; close: () => void }) {
  const queryClient = useQueryClient();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const rename = useMutation({
    ...mutations.updateBoard(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(boardQuery(updated.id).queryKey, updated);
      await queryClient.invalidateQueries({
        queryKey: listBoardsInfiniteQueryKey({
          path: { workspace_id: updated.workspace_id },
        }),
      });
      close();
    },
    onError: (error) => setFieldErrors(error.fieldErrors),
  });

  function submit(values: Record<string, string>) {
    const parsed = zUpdateBoardBody.safeParse({ name: values.name });
    if (!parsed.success) {
      setFieldErrors(issueFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    rename.mutate({ path: { board_id: board.id }, body: parsed.data });
  }

  return (
    <Form label="Rename the board" errors={fieldErrors} onSubmit={submit}>
      <TextField
        label="Board name"
        name="name"
        defaultValue={board.name}
        autoComplete="off"
        isRequired
      />
      <FormError
        message={
          rename.error && Object.keys(rename.error.fieldErrors).length === 0
            ? rename.error.message
            : null
        }
      />
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onPress={close}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" isPending={rename.isPending}>
          Rename board
        </Button>
      </div>
    </Form>
  );
}
