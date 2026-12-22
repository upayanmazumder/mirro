import { useState } from "react";
import { toUserMessage } from "../../api/errors";
import type { Comment, CommentAuthor, Thread } from "../../api/gen";
import { relativeTime } from "../../lib/relativeTime";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import { Switch } from "../../ui/Switch";
import { CommentComposer } from "./CommentComposer";
import { isPending, useThreadMutations } from "./hooks";
import { parseMentions } from "./mentions";
import { ReactionBar } from "./ReactionBar";

type ThreadViewProps = {
  boardId: string;
  thread: Thread;
  user: CommentAuthor;
  canComment: boolean;
};

export function ThreadView({
  boardId,
  thread,
  user,
  canComment,
}: ThreadViewProps) {
  const { updateThread, createComment } = useThreadMutations(boardId, user);
  const resolved = thread.resolved_at !== null;
  const saving = isPending(thread.id);
  const error = updateThread.error ?? createComment.error;

  return (
    <div className="flex flex-col gap-3">
      <Switch
        label="Resolved"
        isSelected={resolved}
        isDisabled={!canComment || saving || updateThread.isPending}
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
            isOwn={comment.author_id === user.id}
            canComment={canComment}
          />
        ))}
      </ul>
      {error ? <FormError message={toUserMessage(error)} /> : null}
      {canComment && !saving ? (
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
  isOwn,
  canComment,
}: {
  boardId: string;
  comment: Comment;
  isOwn: boolean;
  canComment: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const { updateComment, deleteComment } = useThreadMutations(boardId);
  const deleted = comment.deleted_at !== null;
  const saving = isPending(comment.id);
  const error = updateComment.error ?? deleteComment.error;

  return (
    <li className={`flex flex-col gap-1.5 ${saving ? "opacity-70" : ""}`}>
      <span className="flex items-center gap-2 text-sm">
        <Avatar user={comment.author} size={24} />
        <span className="font-bold">{comment.author.name}</span>
        <span className="text-muted">
          <time
            dateTime={comment.created_at}
            title={new Date(comment.created_at).toLocaleString()}
          >
            {relativeTime(comment.created_at)}
          </time>
          {comment.edited_at && !deleted ? " · Edited" : null}
          {saving ? " · Sending" : null}
        </span>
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
      {error ? <FormError message={toUserMessage(error)} /> : null}
      {deleted || saving ? null : (
        <ReactionBar
          boardId={boardId}
          comment={comment}
          canReact={canComment}
        />
      )}
      {isOwn && !deleted && !editing && !saving ? (
        <div className="flex gap-1">
          <Button variant="quiet" size="sm" onPress={() => setEditing(true)}>
            Edit
          </Button>
          <Button
            variant="quiet"
            size="sm"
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
