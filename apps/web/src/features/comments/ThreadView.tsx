import { useState } from "react";
import { toUserMessage } from "../../api/errors";
import type { Comment, Thread } from "../../api/gen";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import { Switch } from "../../ui/Switch";
import { CommentComposer } from "./CommentComposer";
import { useMemberNames, useThreadMutations } from "./hooks";
import { parseMentions } from "./mentions";

type ThreadViewProps = {
  boardId: string;
  thread: Thread;
  userId: string;
  canComment: boolean;
};

export function ThreadView({
  boardId,
  thread,
  userId,
  canComment,
}: ThreadViewProps) {
  const nameOf = useMemberNames(boardId);
  const { updateThread, createComment } = useThreadMutations(boardId);
  const resolved = thread.resolved_at !== null;
  const error = updateThread.error ?? createComment.error;

  return (
    <div className="flex flex-col gap-3">
      <Switch
        label="Resolved"
        isSelected={resolved}
        isDisabled={!canComment || updateThread.isPending}
        onChange={(next) =>
          updateThread.mutate({
            path: { thread_id: thread.id },
            body: { resolved: next },
          })
        }
      />
      <ul aria-label="Comments" className="flex flex-col gap-2">
        {thread.comments.map((comment) => (
          <CommentItem
            key={comment.id}
            boardId={boardId}
            comment={comment}
            author={nameOf(comment.author_id)}
            isOwn={comment.author_id === userId}
          />
        ))}
      </ul>
      <FormError message={error ? toUserMessage(error) : null} />
      {canComment ? (
        <CommentComposer
          boardId={boardId}
          label="Reply"
          submitLabel="Reply"
          isPending={createComment.isPending}
          onSubmit={(body) =>
            createComment
              .mutateAsync({ path: { thread_id: thread.id }, body: { body } })
              .then(
                () => true,
                () => false,
              )
          }
        />
      ) : null}
    </div>
  );
}

export function CommentBody({ body }: { body: string }) {
  return (
    <p className="break-words whitespace-pre-wrap">
      {parseMentions(body).map((segment, index) =>
        segment.kind === "text" ? (
          segment.text
        ) : (
          <span key={index} className="text-accent font-bold">
            @{segment.name}
          </span>
        ),
      )}
    </p>
  );
}

function CommentItem({
  boardId,
  comment,
  author,
  isOwn,
}: {
  boardId: string;
  comment: Comment;
  author: string;
  isOwn: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const { updateComment, deleteComment } = useThreadMutations(boardId);
  const deleted = comment.deleted_at !== null;
  const error = updateComment.error ?? deleteComment.error;

  return (
    <li className="rounded-control border-grid flex flex-col gap-1 border p-2">
      <span className="text-sm">
        <span className="font-bold">{author}</span> ·{" "}
        <time dateTime={comment.created_at}>
          {new Date(comment.created_at).toLocaleString()}
        </time>
        {comment.edited_at && !deleted ? " · Edited" : null}
      </span>
      {deleted ? (
        <p className="text-sm italic">This comment was deleted.</p>
      ) : editing ? (
        <CommentComposer
          boardId={boardId}
          label="Edit the comment"
          submitLabel="Save"
          initialBody={comment.body}
          isPending={updateComment.isPending}
          onCancel={() => setEditing(false)}
          onSubmit={(body) =>
            updateComment
              .mutateAsync({ path: { comment_id: comment.id }, body: { body } })
              .then(
                () => {
                  setEditing(false);
                  return true;
                },
                () => false,
              )
          }
        />
      ) : (
        <CommentBody body={comment.body} />
      )}
      <FormError message={error ? toUserMessage(error) : null} />
      {isOwn && !deleted && !editing ? (
        <div className="flex gap-2">
          <Button variant="quiet" onPress={() => setEditing(true)}>
            Edit
          </Button>
          <Button
            variant="quiet"
            isPending={deleteComment.isPending}
            onPress={() =>
              deleteComment.mutate({ path: { comment_id: comment.id } })
            }
          >
            Delete
          </Button>
        </div>
      ) : null}
    </li>
  );
}
