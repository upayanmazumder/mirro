-- +goose Up
-- A workspace owner holds owner on every board in the workspace. Remove board roles that lowered it.
DELETE FROM board_members bm
USING boards b, workspace_members wm
WHERE bm.board_id = b.id
  AND wm.workspace_id = b.workspace_id
  AND wm.user_id = bm.user_id
  AND wm.role = 'owner';

-- +goose Down
SELECT 1;
