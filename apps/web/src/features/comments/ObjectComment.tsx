import type { BoardObject } from "@mirro/board-model";
import { toUserMessage } from "../../api/errors";
import { FormError } from "../../ui/FormError";
import { CommentComposer } from "./CommentComposer";
import { useThreadMutations } from "./hooks";
import { anchorFor } from "./threads";

type ObjectCommentProps = {
  boardId: string;
  object: BoardObject;
  /** Runs after the thread saved, or when the person cancels. */
  onDone: () => void;
};

/** Starts a thread on one object, from the canvas toolbar or its menu. */
export function ObjectComment({ boardId, object, onDone }: ObjectCommentProps) {
  const { createThread } = useThreadMutations(boardId);
  return (
    <div className="flex flex-col gap-2">
      <CommentComposer
        boardId={boardId}
        label="New comment"
        submitLabel="Add comment"
        isPending={createThread.isPending}
        onCancel={onDone}
        onSubmit={(body) =>
          createThread
            .mutateAsync({
              path: { board_id: boardId },
              body: { object_id: object.id, ...anchorFor(object), body },
            })
            .then(
              () => {
                onDone();
                return true;
              },
              () => false,
            )
        }
      />
      <FormError
        message={createThread.error ? toUserMessage(createThread.error) : null}
      />
    </div>
  );
}
