-- name: CreateEvalUser :one
INSERT INTO users (email, name)
VALUES ($1, $2)
RETURNING id;

-- name: CreateEvalWorkspace :one
INSERT INTO workspaces (name, created_by)
VALUES ($1, $2)
RETURNING id;

-- name: AddEvalWorkspaceMember :exec
INSERT INTO workspace_members (workspace_id, user_id, role)
VALUES ($1, $2, $3);

-- name: CreateEvalBoard :one
INSERT INTO boards (workspace_id, name, created_by)
VALUES ($1, $2, $3)
RETURNING id;

-- name: AddEvalBoardMember :exec
INSERT INTO board_members (board_id, user_id, role)
VALUES ($1, $2, $3);

-- name: CreateEvalAPIToken :exec
INSERT INTO api_tokens (user_id, name, token_hash, expires_at)
VALUES ($1, $2, $3, $4);

-- name: DeleteOldEvalWorkspaces :execrows
-- Only eval accounts own eval workspaces. Matching on the name would also delete real workspaces.
DELETE FROM workspaces w
USING users u
WHERE w.created_by = u.id
  AND u.email LIKE '%@' || sqlc.arg('domain')::text
  AND w.created_at < now() - interval '48 hours';

-- name: ListOldEvalUsers :many
SELECT id FROM users
WHERE email LIKE '%@' || sqlc.arg('domain')::text
  AND created_at < now() - interval '48 hours';

-- name: DeleteEvalUser :execrows
-- Foreign keys are checked at the end of the statement, so the access rows and the user go together.
WITH tokens AS (
  DELETE FROM api_tokens WHERE user_id = sqlc.arg('user_id')
), refresh AS (
  DELETE FROM refresh_tokens r USING sessions s WHERE r.session_id = s.id AND s.user_id = sqlc.arg('user_id')
), user_sessions AS (
  DELETE FROM sessions WHERE user_id = sqlc.arg('user_id')
), user_notifications AS (
  DELETE FROM notifications WHERE user_id = sqlc.arg('user_id') OR actor_id = sqlc.arg('user_id')
), workspace_roles AS (
  DELETE FROM workspace_members WHERE user_id = sqlc.arg('user_id')
), board_roles AS (
  DELETE FROM board_members WHERE user_id = sqlc.arg('user_id')
)
DELETE FROM users target WHERE target.id = sqlc.arg('user_id');
