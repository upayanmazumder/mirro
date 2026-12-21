-- name: CreateShareLink :one
INSERT INTO share_links (board_id, token_hash, role, expires_at, created_by)
VALUES ($1, $2, $3, $4, $5)
RETURNING *;

-- name: ListShareLinksByCreatedDesc :many
SELECT id, board_id, role, expires_at, revoked_at, created_by, created_at
FROM share_links
WHERE board_id = sqlc.arg('board_id')
  AND (sqlc.arg('cursor_key')::text = '' OR (created_at, id) < (sqlc.arg('cursor_key')::timestamptz, sqlc.arg('cursor_id')::uuid))
ORDER BY created_at DESC, id DESC
LIMIT sqlc.arg('limit');

-- name: RevokeShareLink :execrows
UPDATE share_links
SET revoked_at = now()
WHERE id = $1 AND board_id = $2 AND revoked_at IS NULL;

-- name: GetShareLinkByToken :one
SELECT sl.id, sl.board_id, sl.role, sl.expires_at, sl.revoked_at,
       (sl.expires_at IS NOT NULL AND sl.expires_at <= now())::boolean AS expired
FROM share_links sl
JOIN boards b ON b.id = sl.board_id AND b.deleted_at IS NULL
WHERE sl.token_hash = $1
FOR UPDATE OF sl;

-- name: GetEffectiveBoardRole :one
SELECT COALESCE(
  (SELECT bm.role FROM board_members bm WHERE bm.board_id = $1 AND bm.user_id = $2),
  (SELECT wm.role FROM workspace_members wm JOIN boards b ON b.workspace_id = wm.workspace_id WHERE b.id = $1 AND wm.user_id = $2),
  ''
)::text AS role;

-- name: UpsertBoardMember :exec
INSERT INTO board_members (board_id, user_id, role)
VALUES ($1, $2, $3)
ON CONFLICT (board_id, user_id) DO UPDATE
SET role = EXCLUDED.role;

-- name: GetBoardForAccept :one
SELECT * FROM boards WHERE id = $1 AND deleted_at IS NULL;
