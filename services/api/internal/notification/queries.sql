-- name: InsertNotification :one
INSERT INTO notifications (user_id, kind, board_id, thread_id, comment_id, ai_job_id, actor_id)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: ListNotificationsByCreatedDesc :many
SELECT sqlc.embed(n), b.name AS board_name, u.name AS actor_name
FROM notifications n
JOIN boards b ON b.id = n.board_id
LEFT JOIN users u ON u.id = n.actor_id
WHERE n.user_id = sqlc.arg('user_id')
  AND (sqlc.arg('unread_only')::boolean = FALSE OR n.read_at IS NULL)
  AND (sqlc.arg('cursor_key')::text = '' OR (n.created_at, n.id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY n.created_at DESC, n.id DESC
LIMIT sqlc.arg('limit');

-- name: GetNotificationNames :one
SELECT b.name AS board_name, u.name AS actor_name
FROM notifications n
JOIN boards b ON b.id = n.board_id
LEFT JOIN users u ON u.id = n.actor_id
WHERE n.id = $1;

-- name: MarkNotificationsRead :execrows
UPDATE notifications
SET read_at = now()
WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL;
