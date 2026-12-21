import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { ArrowLeft, Sparkles } from "lucide-react";
import { useState } from "react";
import { toUserMessage } from "../../api/errors";
import type { User } from "../../api/gen";
import { mutations } from "../../api/mutations";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import { Link } from "../../ui/Link";
import { NameField } from "../../ui/NameField";
import { CommentPins } from "../comments/CommentPins";
import { CommentsPanel } from "../comments/CommentsPanel";
import { useCommentEvents } from "../comments/useCommentEvents";
import { HistoryPanel } from "../history/HistoryPanel";
import { NotificationBell } from "../notifications/NotificationBell";
import { useHistoryEvents } from "../history/useHistoryEvents";
import { IDENTITY_CAMERA } from "../presence/camera";
import { PeopleList } from "../presence/PeopleList";
import { PresenceOverlay } from "../presence/PresenceOverlay";
import { ConnectionStatus } from "../realtime/ConnectionStatus";
import { useBoardRealtime } from "../realtime/useBoardRealtime";
import { boardQuery } from "./queries";
import { ShareDialog } from "./ShareDialog";
import { SidePanel, type PanelTab } from "./SidePanel";
import { ToolRail } from "./ToolRail";
import { ZoomControls } from "./ZoomControls";

const NO_SELECTION: readonly string[] = [];

export function BoardShell({ boardId, user }: { boardId: string; user: User }) {
  const queryClient = useQueryClient();
  const { data: board } = useSuspenseQuery(boardQuery(boardId));
  const realtime = useBoardRealtime(boardId);
  useHistoryEvents(boardId, realtime?.provider ?? null);
  useCommentEvents(boardId, realtime?.provider ?? null);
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
          {realtime ? (
            <>
              <ConnectionStatus provider={realtime.provider} />
              <PeopleList awareness={realtime.awareness} self={user} />
            </>
          ) : (
            <ul aria-label="People on this board" className="flex -space-x-2">
              <li>
                <Avatar user={user} />
              </li>
            </ul>
          )}
          <NotificationBell />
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
        <ToolRail canEdit={can("board.edit")} />
        <section
          aria-label="Canvas"
          className="bg-paper relative min-w-0 flex-1"
        >
          <ZoomControls />
          <CommentPins
            boardId={boardId}
            userId={user.id}
            canComment={can("comment.write")}
            doc={realtime?.doc ?? null}
            camera={IDENTITY_CAMERA}
          />
          {realtime ? (
            <PresenceOverlay
              awareness={realtime.awareness}
              doc={realtime.doc}
              user={user}
              camera={IDENTITY_CAMERA}
              selection={NO_SELECTION}
            />
          ) : null}
        </section>
        <SidePanel
          isOpen={panelOpen}
          onOpenChange={setPanelOpen}
          tab={tab}
          onTabChange={setTab}
          comments={
            <CommentsPanel
              boardId={boardId}
              userId={user.id}
              canComment={can("comment.write")}
              doc={realtime?.doc ?? null}
            />
          }
          history={
            <HistoryPanel
              boardId={boardId}
              canSave={can("version.save")}
              canRestore={can("version.restore")}
            />
          }
        />
      </div>
    </div>
  );
}
