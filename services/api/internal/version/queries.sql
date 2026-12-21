-- name: ListVersionsByCreatedDesc :many
SELECT id, board_id, name, kind, object_count, created_by, created_at
FROM board_versions
WHERE board_id = sqlc.arg('board_id')
  AND (sqlc.arg('kind')::text = '' OR kind = sqlc.arg('kind')::text)
  AND (sqlc.arg('cursor_key')::text = '' OR (created_at, id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY created_at DESC, id DESC
LIMIT sqlc.arg('limit');

-- name: GetVersion :one
SELECT id, board_id, name, kind, object_count, created_by, created_at
FROM board_versions
WHERE id = $1 AND board_id = $2;
