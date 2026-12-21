import { createFileRoute } from "@tanstack/react-router";
import { BoardShell } from "../features/boards/BoardShell";
import { boardQuery } from "../features/boards/queries";
import { BoardCanvas } from "../features/canvas/BoardCanvas";
import { CommentPins } from "../features/comments/CommentPins";
import { PresenceOverlay } from "../features/presence/PresenceOverlay";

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
  return (
    <BoardShell
      boardId={boardId}
      user={user}
      canvas={({ canEdit, canComment, realtime }) => (
        <BoardCanvas
          key={boardId}
          boardId={boardId}
          userId={user.id}
          canEdit={canEdit}
          doc={realtime.doc}
          layer={(camera, selection) => (
            <>
              <CommentPins
                boardId={boardId}
                userId={user.id}
                canComment={canComment}
                doc={realtime.doc}
                camera={camera}
              />
              <PresenceOverlay
                awareness={realtime.awareness}
                doc={realtime.doc}
                user={user}
                camera={camera}
                selection={selection}
              />
            </>
          )}
        />
      )}
    />
  );
}
