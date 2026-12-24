-- name: CreateUser :one
INSERT INTO users (email, name, password_hash)
VALUES ($1, $2, $3)
RETURNING *;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1;

-- name: UpdateProfile :one
UPDATE users
SET name = COALESCE(sqlc.narg('name')::text, name),
    avatar_url = CASE WHEN sqlc.arg('set_avatar')::boolean THEN sqlc.narg('avatar_url')::text ELSE avatar_url END
WHERE id = sqlc.arg('id')
RETURNING *;

-- name: CreateSession :one
INSERT INTO sessions (user_id, expires_at, user_agent, ip)
VALUES ($1, $2, $3, NULLIF(sqlc.arg(ip)::text, '')::inet)
RETURNING *;

-- name: GetSession :one
SELECT * FROM sessions WHERE id = $1;

-- name: GetSessionForUpdate :one
SELECT * FROM sessions WHERE id = $1 FOR UPDATE;

-- name: TouchSession :exec
UPDATE sessions
SET last_seen_at = now()
WHERE id = $1 AND last_seen_at < now() - interval '1 minute';

-- name: RevokeSession :execrows
UPDATE sessions
SET revoked_at = now()
WHERE id = $1 AND revoked_at IS NULL;

-- name: CreateRefreshToken :one
INSERT INTO refresh_tokens (session_id, token_hash, parent_id, expires_at)
VALUES ($1, $2, sqlc.narg('parent_id'), $3)
RETURNING *;

-- name: GetRefreshTokenForUpdate :one
SELECT * FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE;

-- name: GetRefreshTokenByID :one
SELECT * FROM refresh_tokens WHERE id = $1;

-- name: RotateRefreshToken :exec
UPDATE refresh_tokens
SET rotated_at = now(), replaced_by = $2
WHERE id = $1;

-- name: GetAPITokenByHash :one
SELECT * FROM api_tokens WHERE token_hash = $1;

-- name: TouchAPIToken :exec
UPDATE api_tokens
SET last_used_at = now()
WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute');

-- name: GetLatestActiveSession :one
SELECT * FROM sessions
WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
ORDER BY created_at DESC
LIMIT 1;

-- name: GetUserByGithubID :one
SELECT * FROM users WHERE github_id = $1;

-- name: CreateGithubUser :one
INSERT INTO users (email, name, avatar_url, github_id)
VALUES ($1, $2, sqlc.narg('avatar_url'), $3)
RETURNING *;

-- name: LinkGithubUser :one
-- Linking by email drops the password, because signup never proved who owns the email.
UPDATE users
SET github_id = $2, avatar_url = COALESCE(avatar_url, sqlc.narg('avatar_url')), password_hash = NULL
WHERE id = $1
RETURNING *;

-- name: GetUserByGoogleSub :one
SELECT * FROM users WHERE google_sub = $1;

-- name: CreateGoogleUser :one
INSERT INTO users (email, name, avatar_url, google_sub)
VALUES ($1, $2, sqlc.narg('avatar_url'), $3)
RETURNING *;

-- name: LinkGoogleUser :one
-- Linking by email drops the password, because signup never proved who owns the email.
-- The update skips an account that holds another Google subject, so a second Google
-- account with the same email cannot take it over.
UPDATE users
SET google_sub = $2, avatar_url = COALESCE(avatar_url, sqlc.narg('avatar_url')), password_hash = NULL
WHERE id = $1 AND (google_sub IS NULL OR google_sub = $2)
RETURNING *;

-- name: UpdateGoogleProfile :one
UPDATE users
SET name = $2, avatar_url = COALESCE(sqlc.narg('avatar_url'), avatar_url)
WHERE id = $1
RETURNING *;

-- name: RevokeUserSessions :many
UPDATE sessions
SET revoked_at = now()
WHERE user_id = $1 AND revoked_at IS NULL
RETURNING id;

-- name: UpdateGithubProfile :one
UPDATE users
SET name = $2, avatar_url = COALESCE(sqlc.narg('avatar_url'), avatar_url)
WHERE id = $1
RETURNING *;

-- name: GetUserPreferences :one
SELECT * FROM user_preferences WHERE user_id = $1;

-- name: UpsertUserPreferences :one
INSERT INTO user_preferences (user_id, theme, contrast)
VALUES ($1, $2, $3)
ON CONFLICT (user_id) DO UPDATE
SET theme = EXCLUDED.theme, contrast = EXCLUDED.contrast, updated_at = now()
RETURNING *;
