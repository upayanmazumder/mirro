import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { ArrowLeft, Sparkles } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toUserMessage } from "../../api/errors";
import type { User } from "../../api/gen";
import { mutations } from "../../api/mutations";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import { Link } from "../../ui/Link";
import { NameField } from "../../ui/NameField";
import { boardQuery } from "./queries";
import { ShareDialog } from "./ShareDialog";
import { SidePanel, type PanelTab } from "./SidePanel";

interface BoardShellProps {
  boardId: string;
  user: User;
  /** Renders the tool rail and the canvas. The route passes it, so boards does not import canvas internals. */
  canvas: (canEdit: boolean) => ReactNode;
  /** The content of the Objects tab, which the route also passes. */
  objects: ReactNode;
  /** The content of the AI tab. */
  ai: ReactNode;
}

export function BoardShell({
  boardId,
  user,
  canvas,
  objects,
  ai,
}: BoardShellProps) {
  const queryClient = useQueryClient();
  const { data: board } = useSuspenseQuery(boardQuery(boardId));
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<PanelTab>("objects");
  const rename = useMutation({
    ...mutations.updateBoard(),
    onSuccess: (updated) =>
      queryClient.setQueryData(boardQuery(boardId).queryKey, updated),
  });
  const can = (capability: (typeof board.capabilities)[number]) =>
    board.capabilities.includes(capability);

  return (
    <div className="grid h-dvh grid-rows-[auto_1fr] overflow-hidden">
      <header className="border-grid bg-rail flex items-center gap-3 border-b px-3 py-2">
        <Link
          to="/w/$workspaceId"
          params={{ workspaceId: board.workspace_id }}
          aria-label="Back to the workspace"
        >
          <ArrowLeft aria-hidden size={18} />
        </Link>
        <h1 tabIndex={-1} className="sr-only">
          {board.name}
        </h1>
        <NameField
          label="Board name"
          value={board.name}
          isDisabled={!can("board.rename")}
          onSave={(name) =>
            rename.mutate({ path: { board_id: boardId }, body: { name } })
          }
        />
        <FormError
          message={rename.error ? toUserMessage(rename.error) : null}
        />
        <div className="ms-auto flex items-center gap-2">
          <ul aria-label="People on this board" className="flex -space-x-2">
            <li>
              <Avatar user={user} />
            </li>
          </ul>
          {can("share.manage") ? <ShareDialog board={board} /> : null}
          <Button
            onPress={() => {
              setTab("ai");
              setPanelOpen(true);
            }}
          >
            <Sparkles aria-hidden size={16} />
            AI
          </Button>
        </div>
      </header>
      <div className="flex min-h-0">
        {canvas(can("board.edit"))}
        <SidePanel
          isOpen={panelOpen}
          onOpenChange={setPanelOpen}
          tab={tab}
          onTabChange={setTab}
          objects={objects}
          ai={ai}
        />
      </div>
    </div>
  );
}
