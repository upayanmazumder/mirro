-- name: InsertNotification :one
INSERT INTO notifications (user_id, kind, board_id, thread_id, comment_id, ai_job_id, actor_id)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: ListNotificationsByCreatedDesc :many
SELECT *
FROM notifications
WHERE user_id = sqlc.arg('user_id')
  AND (sqlc.arg('unread_only')::boolean = FALSE OR read_at IS NULL)
  AND (sqlc.arg('cursor_key')::text = '' OR (created_at, id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY created_at DESC, id DESC
LIMIT sqlc.arg('limit');

-- name: MarkNotificationsRead :execrows
UPDATE notifications
SET read_at = now()
WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL;
