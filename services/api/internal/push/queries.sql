-- name: UpsertSubscription :exec
INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
VALUES ($1, $2, $3, $4)
ON CONFLICT (endpoint) DO UPDATE
SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, updated_at = now();

-- name: DeleteSubscription :exec
DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2;

-- name: DeleteSubscriptionByID :exec
DELETE FROM push_subscriptions WHERE id = $1;

-- name: ListSubscriptions :many
SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at;

-- name: EnqueuePush :execrows
INSERT INTO outbox (kind, target, payload)
SELECT 'webpush', sqlc.arg('user_id')::uuid::text, sqlc.arg('payload')::bytea
WHERE EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = sqlc.arg('user_id')::uuid);
