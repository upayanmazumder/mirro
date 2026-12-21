-- +goose Up
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email citext NOT NULL UNIQUE, name text NOT NULL,
 avatar_url text, password_hash text, github_id bigint UNIQUE, is_system boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL, revoked_at timestamptz, user_agent text NOT NULL DEFAULT '', ip inet
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE TABLE refresh_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL REFERENCES sessions(id),
 token_hash bytea NOT NULL UNIQUE, parent_id uuid REFERENCES refresh_tokens(id),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, rotated_at timestamptz,
 replaced_by uuid REFERENCES refresh_tokens(id)
);
CREATE INDEX refresh_tokens_session_idx ON refresh_tokens(session_id);
CREATE INDEX refresh_tokens_parent_idx ON refresh_tokens(parent_id);
CREATE INDEX refresh_tokens_replaced_idx ON refresh_tokens(replaced_by);
CREATE TABLE api_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), name text NOT NULL,
 token_hash bytea NOT NULL UNIQUE, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 last_used_at timestamptz, revoked_at timestamptz
);
CREATE INDEX api_tokens_user_idx ON api_tokens(user_id);
CREATE TABLE idempotency_keys (
 user_id uuid NOT NULL REFERENCES users(id), key text NOT NULL, method text NOT NULL, path text NOT NULL,
 request_hash bytea NOT NULL, status smallint, response jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,key)
);
CREATE INDEX idempotency_keys_created_idx ON idempotency_keys(created_at);
CREATE TABLE outbox (
 id bigserial PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('publish','xadd')), target text NOT NULL,
 payload bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz,
 attempts integer NOT NULL DEFAULT 0, last_error text
);
CREATE INDEX outbox_pending_idx ON outbox(id) WHERE published_at IS NULL;
CREATE TABLE workspaces (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, created_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspaces_creator_idx ON workspaces(created_by);
CREATE TABLE workspace_members (
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users(id),
 role text NOT NULL CHECK(role IN ('owner','editor','commenter','viewer')), PRIMARY KEY(workspace_id,user_id)
);
CREATE INDEX workspace_members_user_idx ON workspace_members(user_id);
CREATE TABLE boards (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name text NOT NULL, template text, created_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE INDEX boards_workspace_updated_idx ON boards(workspace_id,updated_at DESC,id);
CREATE INDEX boards_creator_idx ON boards(created_by);
CREATE INDEX boards_name_idx ON boards USING gin(name gin_trgm_ops);
CREATE TABLE board_members (
 board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users(id),
 role text NOT NULL CHECK(role IN ('owner','editor','commenter','viewer')), PRIMARY KEY(board_id,user_id)
);
CREATE INDEX board_members_user_idx ON board_members(user_id);
CREATE TABLE share_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
 token_hash bytea NOT NULL UNIQUE, role text NOT NULL CHECK(role IN ('owner','editor','commenter','viewer')),
 expires_at timestamptz, revoked_at timestamptz, created_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX share_links_board_idx ON share_links(board_id);
CREATE INDEX share_links_creator_idx ON share_links(created_by);
CREATE TABLE board_updates (
 board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE, seq bigserial NOT NULL, data bytea NOT NULL,
 instance_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(board_id,seq)
);
CREATE TABLE board_snapshots (
 board_id uuid PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE, upto_seq bigint NOT NULL,
 state bytea NOT NULL, object_count integer NOT NULL CHECK(object_count >= 0), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE board_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
 name text NOT NULL, kind text NOT NULL CHECK(kind IN ('auto','manual','pre_restore')), state bytea NOT NULL,
 object_count integer NOT NULL CHECK(object_count >= 0), created_by uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX board_versions_board_idx ON board_versions(board_id,created_at DESC,id);
CREATE INDEX board_versions_creator_idx ON board_versions(created_by);
CREATE TABLE comment_threads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
 object_id text, anchor_x double precision NOT NULL, anchor_y double precision NOT NULL, resolved_at timestamptz,
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comment_threads_board_idx ON comment_threads(board_id);
CREATE INDEX comment_threads_creator_idx ON comment_threads(created_by);
CREATE TABLE comments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), thread_id uuid NOT NULL REFERENCES comment_threads(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES users(id), body text NOT NULL CHECK(length(body)<=4000),
 mentions uuid[] NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), edited_at timestamptz, deleted_at timestamptz
);
CREATE INDEX comments_thread_idx ON comments(thread_id);
CREATE INDEX comments_author_idx ON comments(author_id);
CREATE TABLE ai_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('cluster','diagram','summary','critique','voice')),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','failed','canceled','reverted')),
 progress smallint NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100), stage text NOT NULL DEFAULT '',
 input jsonb NOT NULL, result jsonb, changeset jsonb, error text, attempts integer NOT NULL DEFAULT 0,
 requested_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 started_at timestamptz, finished_at timestamptz
);
CREATE INDEX ai_jobs_board_idx ON ai_jobs(board_id,created_at DESC,id);
CREATE INDEX ai_jobs_requester_idx ON ai_jobs(requested_by);
CREATE TABLE ai_job_blobs (
 job_id uuid PRIMARY KEY REFERENCES ai_jobs(id) ON DELETE CASCADE, content_type text NOT NULL,
 data bytea NOT NULL CHECK(octet_length(data)<=2097152)
);
CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 kind text NOT NULL CHECK(kind IN ('mention','reply','ai_job')), board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
 thread_id uuid REFERENCES comment_threads(id) ON DELETE CASCADE, comment_id uuid REFERENCES comments(id) ON DELETE CASCADE,
 ai_job_id uuid REFERENCES ai_jobs(id) ON DELETE CASCADE, actor_id uuid REFERENCES users(id),
 read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications(user_id,read_at,created_at DESC);
CREATE INDEX notifications_board_idx ON notifications(board_id);
CREATE INDEX notifications_thread_idx ON notifications(thread_id);
CREATE INDEX notifications_comment_idx ON notifications(comment_id);
CREATE INDEX notifications_ai_job_idx ON notifications(ai_job_id);
CREATE INDEX notifications_actor_idx ON notifications(actor_id);

-- +goose Down
DROP TABLE notifications, ai_job_blobs, ai_jobs, comments, comment_threads, board_versions,
 board_snapshots, board_updates, share_links, board_members, boards, workspace_members,
 workspaces, outbox, idempotency_keys, api_tokens, refresh_tokens, sessions, users;
DROP EXTENSION pg_trgm;
DROP EXTENSION citext;
