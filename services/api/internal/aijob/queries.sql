-- name: LockRequesterJobs :exec
SELECT pg_advisory_xact_lock(hashtextextended('ai-jobs:' || sqlc.arg('user_id')::uuid::text, 0));

-- name: CountActiveJobsByRequester :one
-- Only recent jobs count, so a job that a lost queue entry left queued cannot block its owner.
SELECT count(*) FROM ai_jobs
WHERE requested_by = $1
  AND status IN ('queued', 'running')
  AND created_at > now() - interval '15 minutes';

-- name: CreateJob :one
INSERT INTO ai_jobs(board_id,kind,input,requested_by) VALUES($1,$2,$3,$4) RETURNING *;

-- name: GetJob :one
SELECT * FROM ai_jobs WHERE id=$1;

-- name: LockJob :one
SELECT * FROM ai_jobs WHERE id=$1 FOR UPDATE;

-- name: ListJobs :many
SELECT * FROM ai_jobs
WHERE board_id=sqlc.arg('board_id')
 AND (sqlc.arg('status')::text='' OR status=sqlc.arg('status'))
 AND (sqlc.arg('kind')::text='' OR kind=sqlc.arg('kind'))
 AND (sqlc.arg('cursor_key')::text='' OR (created_at,id)<(sqlc.arg('cursor_key')::timestamptz,sqlc.arg('cursor_id')::uuid))
ORDER BY created_at DESC,id DESC LIMIT sqlc.arg('limit');

-- name: TransitionJob :one
UPDATE ai_jobs SET status=sqlc.arg('status'),progress=sqlc.arg('progress'),stage=sqlc.arg('stage'),
 result=sqlc.narg('result'),changeset=sqlc.narg('changeset'),error=sqlc.narg('error'),
 attempts=attempts+sqlc.arg('attempt_delta')::integer,
 started_at=CASE WHEN sqlc.arg('status')::text='running' THEN COALESCE(started_at,now()) ELSE started_at END,
 finished_at=CASE WHEN sqlc.arg('status')::text IN ('succeeded','failed','canceled','reverted') THEN now() ELSE finished_at END
WHERE id=sqlc.arg('id') AND status=ANY(sqlc.arg('allowed')::text[]) RETURNING *;

-- name: DeleteJobAudio :exec
DELETE FROM ai_job_blobs WHERE job_id=$1;

-- name: GetJobAudio :one
SELECT content_type,data FROM ai_job_blobs WHERE job_id=$1;

-- name: StoreJobAudio :exec
INSERT INTO ai_job_blobs(job_id,content_type,data) VALUES($1,$2,$3);

-- name: EnsureSystemAuthor :one
INSERT INTO users(email,name,is_system)
VALUES('mirro-ai@mirro.local','Mirro AI',true)
ON CONFLICT(email) DO UPDATE SET name=EXCLUDED.name
WHERE users.is_system
RETURNING id;
