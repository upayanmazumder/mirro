import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useStore } from "zustand";
import { AiPanel } from "../features/ai/AiPanel";
import { BoardShell } from "../features/boards/BoardShell";
import { boardQuery } from "../features/boards/queries";
import { applyAiJob, visibleCenter } from "../features/canvas/ai-job";
import { BoardCanvas } from "../features/canvas/BoardCanvas";
import { ObjectsPanel } from "../features/canvas/ObjectsPanel";
import {
  useCanvasSession,
  type CanvasSession,
} from "../features/canvas/session";

export const Route = createFileRoute("/_auth/b/$boardId")({
  loader: ({ context, params }) =>
    context.queryClient.query({
      ...boardQuery(params.boardId),
      staleTime: "static",
    }),
  component: BoardPage,
});

function BoardPage() {
  const { boardId } = Route.useParams();
  const { user } = Route.useRouteContext();
  const session = useCanvasSession(boardId);
  return (
    <BoardShell
      boardId={boardId}
      user={user}
      canvas={(canEdit) => (
        <BoardCanvas
          key={boardId}
          boardId={boardId}
          userId={user.id}
          canEdit={canEdit}
          session={session}
        />
      )}
      objects={<ObjectsPanel session={session} />}
      ai={<BoardAi boardId={boardId} userId={user.id} session={session} />}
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
      onApplied={(job) => applyAiJob(session, job.id, job.changeset)}
    />
  );
}
