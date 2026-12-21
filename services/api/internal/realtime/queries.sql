-- name: GetUserProfile :one
SELECT name FROM users WHERE id = $1;
