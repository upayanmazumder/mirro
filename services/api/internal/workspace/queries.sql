-- name: CreateWorkspace :one
INSERT INTO workspaces (name, created_by)
VALUES ($1, $2)
RETURNING *;

-- name: GetWorkspace :one
SELECT * FROM workspaces WHERE id = $1;

-- name: UpdateWorkspace :one
UPDATE workspaces
SET name = COALESCE(sqlc.narg('name')::text, name),
    icon = CASE WHEN sqlc.arg('set_icon')::boolean THEN sqlc.narg('icon')::text ELSE icon END,
    color = COALESCE(sqlc.narg('color')::text, color)
WHERE id = sqlc.arg('id')
RETURNING *;

-- name: ListWorkspacesByName :many
SELECT w.id, w.name, w.created_by, w.created_at, w.icon, w.color, wm.role
FROM workspaces w
JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = sqlc.arg('user_id')
WHERE (sqlc.arg('cursor_key')::text = '' OR (w.name, w.id) > (sqlc.arg('cursor_key')::text, sqlc.arg('cursor_id')::uuid))
ORDER BY w.name ASC, w.id ASC
LIMIT sqlc.arg('limit');

-- name: ListWorkspacesNewest :many
SELECT w.id, w.name, w.created_by, w.created_at, w.icon, w.color, wm.role
FROM workspaces w
JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = sqlc.arg('user_id')
WHERE (sqlc.arg('cursor_key')::text = '' OR (w.created_at, w.id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY w.created_at DESC, w.id DESC
LIMIT sqlc.arg('limit');

-- name: UpsertDemoUser :one
INSERT INTO users (email, name, password_hash)
VALUES (sqlc.arg('email'), sqlc.arg('name'), sqlc.arg('password_hash'))
ON CONFLICT (email) DO UPDATE
SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash
RETURNING *;

-- name: UpsertSystemUser :one
-- A system account never signs in, so any credentials on a matching row are removed.
INSERT INTO users (email, name, is_system)
VALUES ($1, $2, true)
ON CONFLICT (email) DO UPDATE
SET name = EXCLUDED.name, is_system = true, password_hash = NULL, github_id = NULL, google_sub = NULL
RETURNING *;

-- name: FindWorkspaceByNameAndCreator :one
SELECT * FROM workspaces
WHERE name = $1 AND created_by = $2
ORDER BY created_at
LIMIT 1;

-- name: UpsertWorkspaceMember :exec
INSERT INTO workspace_members (workspace_id, user_id, role)
VALUES ($1, $2, $3)
ON CONFLICT (workspace_id, user_id) DO UPDATE
SET role = EXCLUDED.role;

-- name: FindDemoBoard :one
SELECT * FROM boards
WHERE workspace_id = $1 AND name = $2 AND deleted_at IS NULL
ORDER BY created_at
LIMIT 1;

-- name: CreateDemoBoard :one
INSERT INTO boards (workspace_id, name, template, created_by)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: AddDemoBoardOwner :exec
INSERT INTO board_members (board_id, user_id, role)
VALUES ($1, $2, 'owner')
ON CONFLICT DO NOTHING;

-- name: ListLiveWorkspaceBoardIDs :many
SELECT id FROM boards WHERE workspace_id = $1 AND deleted_at IS NULL;

-- name: DeleteWorkspace :execrows
DELETE FROM workspaces WHERE id = $1;
