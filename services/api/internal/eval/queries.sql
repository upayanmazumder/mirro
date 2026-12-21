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
DELETE FROM workspaces
WHERE name LIKE 'Eval %' AND created_at < now() - interval '48 hours';
