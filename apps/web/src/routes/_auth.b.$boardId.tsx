import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BoardShell } from "../features/boards/BoardShell";
import { boardQuery } from "../features/boards/queries";
import { BoardCanvas } from "../features/canvas/BoardCanvas";
import { CommentPins } from "../features/comments/CommentPins";
import { ObjectsPanel } from "../features/canvas/ObjectsPanel";
import { useCanvasSession } from "../features/canvas/session";
import { PresenceOverlay } from "../features/presence/PresenceOverlay";
import { useBoardRealtime } from "../features/realtime/useBoardRealtime";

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
  // The route opens the realtime doc, so the canvas and the Objects panel share one session on it.
  const realtime = useBoardRealtime(boardId);
  const session = useCanvasSession(boardId, realtime?.doc);
  return (
    <BoardShell
      boardId={boardId}
      user={user}
      realtime={realtime}
      canvas={({ canEdit, canComment, realtime: open }) => (
        <BoardCanvas
          key={boardId}
          boardId={boardId}
          userId={user.id}
          canEdit={canEdit}
          name={board.name}
          session={session}
          layer={(camera, selection) => (
            <>
              <CommentPins
                boardId={boardId}
                userId={user.id}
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
            </>
          )}
        />
      )}
      objects={<ObjectsPanel session={session} />}
    />
  );
}
