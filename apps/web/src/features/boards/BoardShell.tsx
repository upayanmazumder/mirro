import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { History, PanelBottomOpen, Sparkles } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { toUserMessage } from "../../api/errors";
import type { User } from "../../api/gen";
import { listAiJobsQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { mutations } from "../../api/mutations";
import { useMediaQuery } from "../../lib/useMediaQuery";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { Logo } from "../../ui/brand/Logo";
import { NameField } from "../../ui/NameField";
import { showToast } from "../../ui/Toasts";
import { Tooltip } from "../../ui/Tooltip";
import { AccountMenu } from "../auth/AccountMenu";
import { CommentsPanel } from "../comments/CommentsPanel";
import { useCommentEvents } from "../comments/useCommentEvents";
import { HistoryPanel } from "../history/HistoryPanel";
import { useHistoryEvents } from "../history/useHistoryEvents";
import { NotificationBell } from "../notifications/NotificationBell";
import { usePaletteActions } from "../palette/PaletteProvider";
import { PeopleList, type FollowControl } from "../presence/PeopleList";
import { SaveStatus } from "../realtime/SaveStatus";
import type { BoardRealtime } from "../realtime/useBoardRealtime";
import { useConnection } from "../realtime/useBoardRealtime";
import { BackLink } from "./BackLink";
import { boardQuery } from "./queries";
import { ShareDialog, ShareDialogPanel } from "./ShareDialog";
import { useRenameBoard } from "./useRenameBoard";
import { SidePanel, type PanelTab } from "./SidePanel";

/** What the shell gives the canvas. */
interface CanvasView {
  canEdit: boolean;
  canComment: boolean;
  realtime: BoardRealtime;
  /** True once the doc holds the server copy. */
  synced: boolean;
  /** Controls for the end of the tool dock. Phones get the Panels button here. */
  dockEnd: ReactNode;
}

interface BoardShellProps {
  boardId: string;
  user: User;
  /** Opens the Comments tab first, such as when a notification links to a thread. */
  openThread?: boolean;
  /**
   * Renders the canvas and its tool dock on the realtime doc.
   * The route passes it, so boards does not import canvas internals.
   */
  canvas: (view: CanvasView) => ReactNode;
  /** The realtime doc, which the route opens. It is null until the doc opens. */
  realtime: BoardRealtime | null;
  /** The content of the Objects tab, which the route also passes. */
  objects: ReactNode;
  /** The content of the AI tab. */
  ai: ReactNode;
  /** Lets the people avatars follow a person's view on the canvas. */
  follow?: FollowControl;
}

/** Phones get the panel as a bottom sheet below this width. */
const WIDE = "(min-width: 768px)";
/** The panel starts open only where the board keeps room beside it. */
const ROOMY = "(min-width: 1024px)";

/** Reads the connection, so the canvas learns when the doc first synced. */
function Stage({
  view,
  canvas,
}: {
  view: Omit<CanvasView, "synced">;
  canvas: BoardShellProps["canvas"];
}) {
  const { synced } = useConnection(view.realtime.provider);
  return canvas({ ...view, synced });
}

export function BoardShell({
  boardId,
  user,
  openThread = false,
  canvas,
  objects,
  realtime,
  ai,
  follow,
}: BoardShellProps) {
  const queryClient = useQueryClient();
  const { data: board } = useSuspenseQuery(boardQuery(boardId));
  useHistoryEvents(boardId, realtime?.provider ?? null);
  useCommentEvents(boardId, realtime?.provider ?? null);
  const isSheet = !useMediaQuery(WIDE);
  const [panelOpen, setPanelOpen] = useState(
    () => openThread || matchMedia(ROOMY).matches,
  );
  const [sheetOpen, setSheetOpen] = useState(() => openThread && isSheet);
  const [tab, setTab] = useState<PanelTab>(openThread ? "comments" : "objects");
  const [shareOpen, setShareOpen] = useState(false);
  const navigate = useNavigate();
  const rename = useRenameBoard(board);
  const summarize = useMutation({
    ...mutations.createAiJob(),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: listAiJobsQueryKey({ path: { board_id: boardId } }),
      }),
    onError: (error) =>
      showToast({ title: toUserMessage(error), tone: "danger" }),
  });
  const can = (capability: (typeof board.capabilities)[number]) =>
    board.capabilities.includes(capability);
  const open = (next: PanelTab) => {
    setTab(next);
    if (isSheet) setSheetOpen(true);
    else setPanelOpen(true);
  };
  usePaletteActions([
    ...(can("version.save")
      ? [
          {
            id: "save-version",
            name: "Save a version",
            icon: History,
            onAction: () => open("history"),
          },
        ]
      : []),
    ...(can("ai.run")
      ? [
          {
            id: "summarize",
            name: "Ask Mo to summarize",
            icon: Sparkles,
            onAction: () => {
              summarize.mutate({
                path: { board_id: boardId },
                body: { kind: "summary", scope: "board" },
              });
              open("ai");
            },
          },
        ]
      : []),
  ]);
  const panels = (
    <Tooltip label="Panels">
      <Button
        variant="quiet"
        isIconOnly
        aria-label="Panels"
        onPress={() => setSheetOpen(true)}
      >
        <PanelBottomOpen aria-hidden size={20} />
      </Button>
    </Tooltip>
  );

  return (
    <div className="grid h-dvh grid-rows-[auto_1fr] overflow-hidden">
      <header className="border-line bg-surface flex h-14 min-w-0 items-center gap-1 border-b px-2 md:gap-2 md:px-3">
        <BackLink workspaceId={board.workspace_id} />
        <h1 tabIndex={-1} className="sr-only">
          {board.name}
        </h1>
        <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
          <NameField
            label="Board name"
            value={board.name}
            isDisabled={!can("board.rename")}
            inputClassName="font-heading max-w-md truncate py-1 text-lg font-[500] md:text-xl tracking-[-0.01em] [field-sizing:content]"
            onSave={(name) =>
              rename.mutate({ path: { board_id: boardId }, body: { name } })
            }
          />
          {realtime ? <SaveStatus provider={realtime.provider} /> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1 md:gap-2">
          {realtime ? (
            <PeopleList
              awareness={realtime.awareness}
              self={user}
              follow={follow}
            />
          ) : (
            <ul aria-label="People on this board" className="flex px-1">
              <li>
                <Avatar user={user} />
              </li>
            </ul>
          )}
          <div className="flex items-center max-md:hidden">
            <NotificationBell />
          </div>
          {/* Phones keep the header to the back button, the name, the people, and the settings gear.
              Share and Notifications wait in the gear menu. Ask Mo waits in Panels. */}
          <div className="flex items-center gap-2 max-md:hidden">
            {can("share.manage") ? <ShareDialog board={board} /> : null}
            <Button aria-label="Ask Mo" onPress={() => open("ai")}>
              <Logo size={22} decorative />
              Ask Mo
            </Button>
          </div>
          <AccountMenu
            user={user}
            trigger="settings"
            onShare={
              isSheet && can("share.manage")
                ? () => setShareOpen(true)
                : undefined
            }
            onNotifications={
              isSheet
                ? () => void navigate({ to: "/notifications" })
                : undefined
            }
          />
        </div>
      </header>
      {isSheet && can("share.manage") ? (
        <ShareDialogPanel
          board={board}
          isOpen={shareOpen}
          onOpenChange={setShareOpen}
        />
      ) : null}
      <div className="relative flex min-h-0">
        {realtime ? (
          <Stage
            canvas={canvas}
            view={{
              canEdit: can("board.edit"),
              canComment: can("comment.write"),
              realtime,
              dockEnd: isSheet ? panels : undefined,
            }}
          />
        ) : (
          <section aria-label="Canvas" className="bg-paper min-w-0 flex-1" />
        )}
        <SidePanel
          isOpen={isSheet ? sheetOpen : panelOpen}
          onOpenChange={isSheet ? setSheetOpen : setPanelOpen}
          isSheet={isSheet}
          tab={tab}
          onTabChange={setTab}
          comments={
            <CommentsPanel
              boardId={boardId}
              user={user}
              canComment={can("comment.write")}
              doc={realtime?.doc ?? null}
            />
          }
          history={
            <HistoryPanel
              boardId={boardId}
              canSave={can("version.save")}
              canRestore={can("version.restore")}
              doc={realtime?.doc ?? null}
            />
          }
          objects={objects}
          ai={ai}
        />
      </div>
    </div>
  );
}
