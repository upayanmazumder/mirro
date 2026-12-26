-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1;

-- name: GetWorkspaceMemberRole :one
SELECT role FROM workspace_members
WHERE workspace_id = $1 AND user_id = $2;

-- name: GetWorkspaceMemberUser :one
SELECT u.id, u.email, u.name, u.avatar_url, wm.role, u.created_at
FROM workspace_members wm
JOIN users u ON u.id = wm.user_id
WHERE wm.workspace_id = $1 AND wm.user_id = $2;

-- name: LockWorkspaceOwners :many
SELECT user_id FROM workspace_members
WHERE workspace_id = $1 AND role = 'owner'
FOR UPDATE;

-- name: AddWorkspaceMember :execrows
INSERT INTO workspace_members (workspace_id, user_id, role)
VALUES ($1, $2, $3)
ON CONFLICT DO NOTHING;

-- name: UpdateWorkspaceMemberRole :execrows
UPDATE workspace_members
SET role = $3
WHERE workspace_id = $1 AND user_id = $2;

-- name: DeleteWorkspaceMember :execrows
DELETE FROM workspace_members
WHERE workspace_id = $1 AND user_id = $2;

-- name: ListBoardsWithoutOverride :many
SELECT b.id FROM boards b
LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = sqlc.arg('user_id')
WHERE b.workspace_id = sqlc.arg('workspace_id')
  AND b.deleted_at IS NULL
  AND bm.user_id IS NULL;

-- name: ListWorkspaceMembersByName :many
SELECT u.id, u.email, u.name, u.avatar_url, wm.role, u.created_at
FROM workspace_members wm
JOIN users u ON u.id = wm.user_id
WHERE wm.workspace_id = sqlc.arg('workspace_id')
  AND (sqlc.arg('role')::text = '' OR wm.role = sqlc.arg('role')::text)
  AND (u.name ILIKE '%' || sqlc.arg('q')::text || '%' OR (sqlc.arg('email_search')::boolean AND u.email::text ILIKE '%' || sqlc.arg('q')::text || '%'))
  AND (sqlc.arg('cursor_key')::text = '' OR (u.name, u.id) > (sqlc.arg('cursor_key')::text, sqlc.arg('cursor_id')::uuid))
ORDER BY u.name ASC, u.id ASC
LIMIT sqlc.arg('limit');

-- name: ListWorkspaceMembersNewest :many
SELECT u.id, u.email, u.name, u.avatar_url, wm.role, u.created_at
FROM workspace_members wm
JOIN users u ON u.id = wm.user_id
WHERE wm.workspace_id = sqlc.arg('workspace_id')
  AND (sqlc.arg('role')::text = '' OR wm.role = sqlc.arg('role')::text)
  AND (u.name ILIKE '%' || sqlc.arg('q')::text || '%' OR (sqlc.arg('email_search')::boolean AND u.email::text ILIKE '%' || sqlc.arg('q')::text || '%'))
  AND (sqlc.arg('cursor_key')::text = '' OR (u.created_at, u.id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY u.created_at DESC, u.id DESC
LIMIT sqlc.arg('limit');

-- name: ListBoardMembersByName :many
SELECT u.id, u.email, u.name, u.avatar_url, COALESCE(bm.role, wm.role)::text AS role, u.created_at
FROM boards b
JOIN users u ON (
  EXISTS (SELECT 1 FROM board_members x WHERE x.board_id = b.id AND x.user_id = u.id)
  OR EXISTS (SELECT 1 FROM workspace_members y WHERE y.workspace_id = b.workspace_id AND y.user_id = u.id)
)
LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = u.id
LEFT JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = u.id
WHERE b.id = sqlc.arg('board_id')
  AND b.deleted_at IS NULL
  AND (sqlc.arg('role')::text = '' OR COALESCE(bm.role, wm.role)::text = sqlc.arg('role')::text)
  AND (u.name ILIKE '%' || sqlc.arg('q')::text || '%' OR (sqlc.arg('email_search')::boolean AND u.email::text ILIKE '%' || sqlc.arg('q')::text || '%'))
  AND (sqlc.arg('cursor_key')::text = '' OR (u.name, u.id) > (sqlc.arg('cursor_key')::text, sqlc.arg('cursor_id')::uuid))
ORDER BY u.name ASC, u.id ASC
LIMIT sqlc.arg('limit');

-- name: ListBoardMembersNewest :many
SELECT u.id, u.email, u.name, u.avatar_url, COALESCE(bm.role, wm.role)::text AS role, u.created_at
FROM boards b
JOIN users u ON (
  EXISTS (SELECT 1 FROM board_members x WHERE x.board_id = b.id AND x.user_id = u.id)
  OR EXISTS (SELECT 1 FROM workspace_members y WHERE y.workspace_id = b.workspace_id AND y.user_id = u.id)
)
LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = u.id
LEFT JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = u.id
WHERE b.id = sqlc.arg('board_id')
  AND b.deleted_at IS NULL
  AND (sqlc.arg('role')::text = '' OR COALESCE(bm.role, wm.role)::text = sqlc.arg('role')::text)
  AND (u.name ILIKE '%' || sqlc.arg('q')::text || '%' OR (sqlc.arg('email_search')::boolean AND u.email::text ILIKE '%' || sqlc.arg('q')::text || '%'))
  AND (sqlc.arg('cursor_key')::text = '' OR (u.created_at, u.id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY u.created_at DESC, u.id DESC
LIMIT sqlc.arg('limit');

-- name: UpsertBoardMember :exec
INSERT INTO board_members (board_id, user_id, role)
VALUES ($1, $2, $3)
ON CONFLICT (board_id, user_id) DO UPDATE
SET role = EXCLUDED.role;

-- name: DeleteWorkspaceBoardOverrides :exec
-- A workspace owner holds owner on every board, so a board role can only lower it.
DELETE FROM board_members bm
USING boards b
WHERE bm.board_id = b.id
  AND b.workspace_id = sqlc.arg('workspace_id')
  AND bm.user_id = sqlc.arg('user_id');

-- name: DeleteBoardMember :execrows
DELETE FROM board_members
WHERE board_id = $1 AND user_id = $2;

-- name: GetInheritedBoardRole :one
SELECT wm.role
FROM boards b
JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = sqlc.arg('user_id')
WHERE b.id = sqlc.arg('board_id');

-- name: CanSeeBoardMemberEmails :one
-- Emails stay with people who run the workspace. Board-only guests and workspace viewers do not see them.
SELECT EXISTS (
  SELECT 1 FROM boards b
  JOIN workspace_members wm ON wm.workspace_id = b.workspace_id
  WHERE b.id = sqlc.arg('board_id') AND wm.user_id = sqlc.arg('user_id') AND wm.role IN ('owner', 'editor')
);
