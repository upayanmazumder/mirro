import { useNavigate } from "@tanstack/react-router";
import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { MenuTrigger } from "react-aria-components";
import { issueFieldErrors, type FieldErrors } from "../../api/errors";
import type { Board } from "../../api/gen";
import { zUpdateBoardBody } from "../../api/gen/zod.gen";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Form } from "../../ui/Form";
import { Menu, MenuItem } from "../../ui/Menu";
import { Popover } from "../../ui/Popover";
import { TextField } from "../../ui/TextField";
import { useRenameBoard } from "./useRenameBoard";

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
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const rename = useRenameBoard(board);

  function submit(values: Record<string, string>) {
    const parsed = zUpdateBoardBody.safeParse({ name: values.name });
    if (!parsed.success) {
      setFieldErrors(issueFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    // The card shows the new name at once, so the dialog closes without waiting for the server.
    rename.mutate({ path: { board_id: board.id }, body: parsed.data });
    close();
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
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onPress={close}>
          Cancel
        </Button>
        <Button type="submit" variant="primary">
          Rename board
        </Button>
      </div>
    </Form>
  );
}
