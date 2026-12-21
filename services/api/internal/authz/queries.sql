-- name: GetBoardRole :one
SELECT (CASE WHEN bm.role IS NOT NULL THEN bm.role ELSE wm.role END)::text AS role
FROM boards b
LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = sqlc.arg('user_id')
LEFT JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = sqlc.arg('user_id')
WHERE b.id = sqlc.arg('board_id')
  AND b.deleted_at IS NULL
  AND (bm.user_id IS NOT NULL OR wm.user_id IS NOT NULL);

-- name: GetWorkspaceRole :one
SELECT wm.role AS role
FROM workspaces w
JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = sqlc.arg('user_id')
WHERE w.id = sqlc.arg('workspace_id');
