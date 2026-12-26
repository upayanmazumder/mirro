import { useInfiniteQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Maximize } from "lucide-react";
import { z } from "zod/mini";
import { useStore } from "zustand";
import { configQuery } from "../api/client";
import type { AiJob } from "../api/gen";
import { AiPanel } from "../features/ai/AiPanel";
import { AiResultBar } from "../features/ai/AiResultBar";
import { DiagramStatus } from "../features/ai/DiagramStatus";
import { useFinishedJobs } from "../features/ai/useFinishedJobs";
import {
  aiResult,
  createdObjectIds,
  type AiResult,
} from "../features/ai/result";
import { BoardShell } from "../features/boards/BoardShell";
import { boardMembersQuery, boardQuery } from "../features/boards/queries";
import { useBoardGone } from "../features/boards/useBoardGone";
import {
  applyAiJob,
  outsideView,
  showObjects,
  visibleCenter,
  waitForObjects,
} from "../features/canvas/ai-job";
import { BoardCanvas } from "../features/canvas/BoardCanvas";
import { CommentPins } from "../features/comments/CommentPins";
import { ObjectComment } from "../features/comments/ObjectComment";
import { useFollow } from "../features/canvas/follow";
import { ObjectsPanel } from "../features/canvas/ObjectsPanel";
import { usePreviewUploader } from "../features/canvas/previewUploader";
import {
  fitBoard,
  useCanvasSession,
  type CanvasSession,
} from "../features/canvas/session";
import { ToolSheet, toolIcons } from "../features/canvas/ToolDock";
import { TOOLS } from "../features/canvas/tools";
import { usePaletteActions } from "../features/palette/PaletteProvider";
import { FollowBanner } from "../features/presence/FollowBanner";
import { PresenceOverlay } from "../features/presence/PresenceOverlay";
import {
  useBoardRealtime,
  useEverSynced,
} from "../features/realtime/useBoardRealtime";
import { useChipsReserve, useVoteState } from "../features/session/hooks";
import { ReactButton } from "../features/session/ReactButton";
import { ReactionChips } from "../features/session/ReactionChips";
import { SessionBanners } from "../features/session/SessionBanners";
import { SessionDock, SessionMore } from "../features/session/SessionDock";
import { recordRecent } from "../lib/recent";
import { useTitle } from "../lib/useTitle";

export const Route = createFileRoute("/_auth/b/$boardId")({
  // A notification links to its comment thread, so the board opens with the Comments tab.
  validateSearch: z.object({ thread: z.optional(z.string()) }),
  loader: ({ context, params }) =>
    context.queryClient.query({
      ...boardQuery(params.boardId),
      staleTime: "static",
    }),
  component: BoardPage,
});

function BoardPage() {
  const { boardId } = Route.useParams();
  const { thread } = Route.useSearch();
  const { user } = Route.useRouteContext();
  const { data: board } = useSuspenseQuery(boardQuery(boardId));
  const { data: config } = useSuspenseQuery(configQuery());
  useTitle(board.name);
  // The route opens the realtime doc, so the canvas and the Objects panel share one session on it.
  const realtime = useBoardRealtime(boardId);
  useBoardGone(boardId, realtime);
  const everSynced = useEverSynced(realtime);
  const session = useCanvasSession(boardId, realtime?.doc);
  const members = useInfiniteQuery(boardMembersQuery(boardId));
  const pages = members.data?.pages;
  const authors = new Map(
    (pages ?? []).flatMap((page) =>
      page.items.map((member) => [member.user.id, member.user.name] as const),
    ),
  );
  const { name, workspace_id: workspaceId } = board;
  useEffect(() => {
    recordRecent({ id: boardId, name, workspaceId });
  }, [boardId, name, workspaceId]);
  usePreviewUploader(session, board);
  const [result, setResult] = useState<AiResult | null>(null);
  const latestJob = useRef<string | null>(null);
  const onApplied = (job: AiJob) => {
    applyAiJob(session, job.id, job.changeset);
    latestJob.current = job.id;
    // The job can finish before its objects reach this browser, so the message waits for them.
    void waitForObjects(session.scene, createdObjectIds(job.changeset)).then(
      () => {
        if (latestJob.current !== job.id) return;
        const next = aiResult(
          job,
          (id) => session.scene.get(id)?.type === "sticky",
        );
        session.highlight.show(next.ids);
        setResult(next);
      },
    );
  };
  // The page applies a finished job, so the result shows with the AI panel closed.
  useFinishedJobs(boardId, user.id, onApplied);
  const canEdit = board.capabilities.includes("board.edit");
  usePaletteActions([
    {
      id: "fit",
      name: "Fit the board",
      icon: Maximize,
      onAction: () => fitBoard(session),
    },
    ...TOOLS.filter((tool) => canEdit || !tool.edits).map((tool) => ({
      id: `tool-${tool.id}`,
      name: `${tool.name} tool`,
      icon: toolIcons[tool.id],
      shortcut: tool.key,
      onAction: () => session.store.getState().setTool(tool.id),
    })),
  ]);
  const { following, onFollow, onStop, onView } = useFollow(session);
  const votes = useVoteState(session.doc, user.id, canEdit);
  const reserve = useChipsReserve(session.doc, user.id);
  return (
    <BoardShell
      boardId={boardId}
      user={user}
      openThread={thread !== undefined}
      realtime={realtime}
      follow={{ following, onFollow }}
      canvas={({ canEdit, canComment, realtime: open, synced, dockEnd }) => (
        <BoardCanvas
          key={boardId}
          boardId={boardId}
          userId={user.id}
          canEdit={canEdit}
          name={board.name}
          session={session}
          synced={synced}
          dockEnd={dockEnd}
          votes={votes}
          dockActions={<SessionDock doc={open.doc} userId={user.id} />}
          dockMore={
            <SessionMore
              doc={open.doc}
              userId={user.id}
              tools={(close) => <ToolSheet session={session} onPick={close} />}
            />
          }
          reserve={reserve}
          react={(ids) => (
            <ReactButton doc={open.doc} userId={user.id} ids={ids} />
          )}
          authors={authors}
          aiUserId={config.ai_user_id}
          comment={
            canComment
              ? (object, close) => (
                  <ObjectComment
                    boardId={boardId}
                    object={object}
                    onDone={close}
                  />
                )
              : undefined
          }
          top={
            <>
              <SessionBanners
                doc={open.doc}
                userId={user.id}
                canEdit={canEdit}
              />
              <FollowBanner
                awareness={open.awareness}
                following={following}
                onView={onView}
                onStop={onStop}
              />
              <DiagramStatus boardId={boardId} userId={user.id} />
              {result === null ? null : (
                <BoardResultBar
                  key={result.jobId}
                  boardId={boardId}
                  session={session}
                  result={result}
                  canRevert={board.capabilities.includes("ai.revert")}
                  onDismiss={() => setResult(null)}
                />
              )}
            </>
          }
          layer={(camera, selection) => (
            <>
              <CommentPins
                boardId={boardId}
                user={user}
                canComment={canComment}
                doc={open.doc}
                camera={camera}
              />
              <PresenceOverlay
                awareness={open.awareness}
                doc={open.doc}
                user={user}
                camera={camera}
                selection={selection}
              />
              <ReactionChips
                doc={open.doc}
                scene={session.scene}
                userId={user.id}
                canReact={canEdit}
                camera={camera}
              />
            </>
          )}
        />
      )}
      objects={
        <ObjectsPanel session={session} synced={everSynced} votes={votes} />
      }
      ai={<BoardAi boardId={boardId} userId={user.id} session={session} />}
    />
  );
}

interface BoardResultBarProps {
  boardId: string;
  session: CanvasSession;
  result: AiResult;
  canRevert: boolean;
  onDismiss: () => void;
}

/** The result bar offers Show while a changed object is out of view, so it follows the camera. */
function BoardResultBar({ session, result, ...props }: BoardResultBarProps) {
  const camera = useStore(session.store, (state) => state.camera);
  return (
    <AiResultBar
      {...props}
      result={result}
      onShow={
        outsideView(session, camera, result.ids)
          ? () => showObjects(session, result.ids)
          : undefined
      }
    />
  );
}

interface BoardAiProps {
  boardId: string;
  userId: string;
  session: CanvasSession;
}

function BoardAi({ boardId, userId, session }: BoardAiProps) {
  const { data: board } = useSuspenseQuery(boardQuery(boardId));
  const selection = useStore(session.store, (state) => state.selection);
  return (
    <AiPanel
      boardId={boardId}
      userId={userId}
      canRun={board.capabilities.includes("ai.run")}
      canRevert={board.capabilities.includes("ai.revert")}
      selection={selection}
      origin={() => visibleCenter(session)}
    />
  );
}
