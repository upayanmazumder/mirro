-- name: CreateBoard :one
INSERT INTO boards (workspace_id, name, template, created_by)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: AddBoardOwner :exec
INSERT INTO board_members (board_id, user_id, role)
VALUES ($1, $2, 'owner')
ON CONFLICT DO NOTHING;

-- name: GetBoard :one
SELECT * FROM boards
WHERE id = $1 AND deleted_at IS NULL;

-- name: UpdateBoardName :one
UPDATE boards
SET name = $2, updated_at = now()
WHERE id = $1 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteBoard :execrows
UPDATE boards
SET deleted_at = now(), updated_at = now()
WHERE id = $1 AND deleted_at IS NULL;

-- name: HardDeleteBoard :exec
DELETE FROM boards WHERE id = $1;

-- name: ListBoardsByUpdatedDesc :many
SELECT b.id, b.workspace_id, b.name, b.template, b.created_by, b.created_at, b.updated_at,
       COALESCE(bm.role, wm.role) AS role
FROM boards b
JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = sqlc.arg('user_id')
LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = sqlc.arg('user_id')
WHERE b.workspace_id = sqlc.arg('workspace_id')
  AND b.deleted_at IS NULL
  AND b.name ILIKE '%' || sqlc.arg('q')::text || '%'
  AND (sqlc.arg('template')::text = '' OR b.template = sqlc.arg('template')::text)
  AND (sqlc.arg('cursor_key')::text = '' OR (b.updated_at, b.id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY b.updated_at DESC, b.id DESC
LIMIT sqlc.arg('limit');

-- name: ListBoardsByName :many
SELECT b.id, b.workspace_id, b.name, b.template, b.created_by, b.created_at, b.updated_at,
       COALESCE(bm.role, wm.role) AS role
FROM boards b
JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = sqlc.arg('user_id')
LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = sqlc.arg('user_id')
WHERE b.workspace_id = sqlc.arg('workspace_id')
  AND b.deleted_at IS NULL
  AND b.name ILIKE '%' || sqlc.arg('q')::text || '%'
  AND (sqlc.arg('template')::text = '' OR b.template = sqlc.arg('template')::text)
  AND (sqlc.arg('cursor_key')::text = '' OR (b.name, b.id) > (sqlc.arg('cursor_key')::text, sqlc.arg('cursor_id')::uuid))
ORDER BY b.name ASC, b.id ASC
LIMIT sqlc.arg('limit');

-- name: ListBoardsByCreatedDesc :many
SELECT b.id, b.workspace_id, b.name, b.template, b.created_by, b.created_at, b.updated_at,
       COALESCE(bm.role, wm.role) AS role
FROM boards b
JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = sqlc.arg('user_id')
LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = sqlc.arg('user_id')
WHERE b.workspace_id = sqlc.arg('workspace_id')
  AND b.deleted_at IS NULL
  AND b.name ILIKE '%' || sqlc.arg('q')::text || '%'
  AND (sqlc.arg('template')::text = '' OR b.template = sqlc.arg('template')::text)
  AND (sqlc.arg('cursor_key')::text = '' OR (b.created_at, b.id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY b.created_at DESC, b.id DESC
LIMIT sqlc.arg('limit');
