-- name: CreateThread :one
INSERT INTO comment_threads (board_id, object_id, anchor_x, anchor_y, created_by)
VALUES ($1, $2, $3, $4, $5)
RETURNING *;

-- name: GetThread :one
SELECT * FROM comment_threads WHERE id = $1;

-- name: GetThreadForBoard :one
SELECT * FROM comment_threads WHERE id = $1 AND board_id = $2;

-- name: GetThreadBoard :one
SELECT t.board_id
FROM comment_threads t
JOIN boards b ON b.id = t.board_id AND b.deleted_at IS NULL
WHERE t.id = $1;

-- name: GetCommentBoard :one
SELECT t.board_id
FROM comments c
JOIN comment_threads t ON t.id = c.thread_id
JOIN boards b ON b.id = t.board_id AND b.deleted_at IS NULL
WHERE c.id = $1;

-- name: ListThreadsByCreatedDesc :many
SELECT *
FROM comment_threads t
WHERE t.board_id = sqlc.arg('board_id')
  AND (sqlc.arg('object_id')::text = '' OR t.object_id = sqlc.arg('object_id')::text)
  AND (sqlc.narg('resolved')::boolean IS NULL OR (t.resolved_at IS NOT NULL) = sqlc.narg('resolved')::boolean)
  AND (sqlc.arg('cursor_key')::text = '' OR (t.created_at, t.id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY t.created_at DESC, t.id DESC
LIMIT sqlc.arg('limit');

-- name: ListCommentsByThreadIDs :many
SELECT *
FROM comments
WHERE thread_id = ANY(sqlc.arg('thread_ids')::uuid[])
ORDER BY created_at ASC, id ASC;

-- name: ListCommentAuthors :many
SELECT id, name, avatar_url
FROM users
WHERE id = ANY(sqlc.arg('author_ids')::uuid[]);

-- name: CreateComment :one
INSERT INTO comments (thread_id, author_id, body, mentions)
VALUES ($1, $2, $3, $4::uuid[])
RETURNING *;

-- name: GetCommentForWrite :one
SELECT c.*, t.board_id
FROM comments c
JOIN comment_threads t ON t.id = c.thread_id
WHERE c.id = $1;

-- name: UpdateComment :one
UPDATE comments
SET body = $2, mentions = $3::uuid[], edited_at = now()
WHERE id = $1 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteComment :execrows
-- The row stays so the thread keeps its shape. The text and mentions go with the delete.
UPDATE comments
SET deleted_at = now(), body = '', mentions = '{}'
WHERE id = $1 AND deleted_at IS NULL;

-- name: UpdateThreadResolved :one
UPDATE comment_threads
SET resolved_at = CASE WHEN $2::boolean THEN COALESCE(resolved_at, now()) ELSE NULL END
WHERE id = $1
RETURNING *;

-- name: ThreadParticipants :many
SELECT DISTINCT user_id
FROM (
  SELECT author_id AS user_id FROM comments WHERE thread_id = $1
  UNION
  SELECT created_by AS user_id FROM comment_threads WHERE id = $1
) participants;

-- name: FilterBoardUsers :many
SELECT u.id
FROM users u
WHERE u.id = ANY(sqlc.arg('user_ids')::uuid[])
  AND (
    EXISTS (SELECT 1 FROM board_members bm WHERE bm.board_id = sqlc.arg('board_id') AND bm.user_id = u.id)
    OR EXISTS (
      SELECT 1 FROM workspace_members wm
      JOIN boards b ON b.workspace_id = wm.workspace_id
      WHERE b.id = sqlc.arg('board_id') AND wm.user_id = u.id
    )
  );

-- name: DeleteThread :one
DELETE FROM comment_threads WHERE id = $1 RETURNING *;

-- name: AddReaction :exec
INSERT INTO comment_reactions (comment_id, user_id, reaction)
VALUES ($1, $2, $3)
ON CONFLICT DO NOTHING;

-- name: RemoveReaction :exec
DELETE FROM comment_reactions WHERE comment_id = $1 AND user_id = $2 AND reaction = $3;

-- name: ListReactions :many
SELECT r.comment_id, r.reaction, count(*)::int AS count,
       bool_or(r.user_id = sqlc.arg('user_id')::uuid) AS mine
FROM comment_reactions r
JOIN comments c ON c.id = r.comment_id AND c.deleted_at IS NULL
WHERE r.comment_id = ANY(sqlc.arg('comment_ids')::uuid[])
GROUP BY r.comment_id, r.reaction
ORDER BY array_position(ARRAY['thumbs_up', 'heart', 'tada', 'smile', 'thinking', 'eyes'], r.reaction);
