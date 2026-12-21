import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BoardShell } from "../features/boards/BoardShell";
import { boardQuery } from "../features/boards/queries";
import { BoardCanvas } from "../features/canvas/BoardCanvas";
import { ObjectsPanel } from "../features/canvas/ObjectsPanel";
import { useCanvasSession } from "../features/canvas/session";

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
  const { data: board } = useSuspenseQuery(boardQuery(boardId));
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
          name={board.name}
          session={session}
        />
      )}
      objects={<ObjectsPanel session={session} />}
    />
  );
}
