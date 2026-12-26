# Data model

This page lists the Postgres tables and the service that owns each one.
Contributors read it before they write a migration.

All tables come from the migrations in `services/api/migrations`.
The API runs goose migrations under a Postgres session lock.
The API owns every table except the three board tables marked with sync.
Only the owner writes its tables.

## API tables

### Identity and auth

| Table              | Columns                                                                                                                                                                                      | Constraints and indexes                                                                                                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`            | `id` uuid pk, `email` citext unique, `name`, `avatar_url`, `password_hash` null, `github_id` bigint unique null, `google_sub` text unique null, `is_system` bool default false, `created_at` | `citext` extension. Email is unique, `github_id` is unique, and `google_sub` is unique. `google_sub` holds the stable Google subject id.                                                                                                     |
| `sessions`         | `id` uuid pk, `user_id` fk, `created_at`, `last_seen_at`, `expires_at`, `revoked_at` null, `user_agent`, `ip` inet                                                                           | Index on `user_id`. `expires_at` is absolute at 90 days.                                                                                                                                                                                     |
| `refresh_tokens`   | `id` uuid pk, `session_id` fk, `token_hash` bytea unique, `parent_id` fk null, `created_at`, `expires_at`, `rotated_at` null, `replaced_by` fk null                                          | Indexes on `session_id`, `parent_id`, and `replaced_by`. Stores only `sha256(token)`.                                                                                                                                                        |
| `api_tokens`       | `id` uuid pk, `user_id` fk, `name`, `token_hash` bytea unique, `expires_at`, `created_at`, `last_used_at` null, `revoked_at` null                                                            | Index on `user_id`. Evals create `mro_` tokens with a 24-hour expiry.                                                                                                                                                                        |
| `user_preferences` | `user_id` pk fk cascade, `theme` check `system, light, dark` default `system`, `contrast` check `system, normal, more` default `system`, `updated_at`                                        | One row per user. Deleting the user deletes the row.                                                                                                                                                                                         |
| `idempotency_keys` | `user_id`, `key` text, `method`, `path`, `request_hash` bytea, `status` smallint null, `response` jsonb null, `created_at`                                                                   | Primary key `(user_id, key)`. `key` holds a SHA-256 hash of the client key. `response` holds the response sealed with AES-GCM under a key derived from the client key. Index on `created_at` for hourly cleanup of rows older than 24 hours. |

### Outbox

| Table    | Columns                                                                                                                              | Constraints and indexes                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `outbox` | `id` bigserial pk, `kind`, `target`, `payload` bytea, `created_at`, `published_at` null, `attempts` int default 0, `last_error` null | `kind` check `('publish','xadd','webpush')`. Partial index on `(id) where published_at is null`. |

The outbox relay claims pending rows with `FOR UPDATE SKIP LOCKED LIMIT 100` and marks `published_at` after delivery.
Rows wake the relay through `LISTEN/NOTIFY mirro_outbox`, with a one-second poll as a fallback.

### Web Push

| Table                | Columns                                                                                                  | Constraints and indexes                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `push_subscriptions` | `id` uuid pk, `user_id` fk cascade, `endpoint` text unique, `p256dh`, `auth`, `created_at`, `updated_at` | Index on `user_id`. A new subscription with the same endpoint moves the row to the new person. |

### Workspaces, boards, and sharing

| Table               | Columns                                                                                                                             | Constraints and indexes                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `workspaces`        | `id` uuid pk, `name`, `icon` text null, `color` text default `tomato`, `created_by` fk, `created_at`                                | `icon` holds at most 8 characters. `color` check `tomato, butter, mint, sky, lilac, sand`. Index on `created_by`.   |
| `workspace_members` | `workspace_id` fk, `user_id` fk, `role`                                                                                             | Primary key `(workspace_id, user_id)`. Role check `owner, editor, commenter, viewer`. Index on `user_id`.           |
| `boards`            | `id` uuid pk, `workspace_id` fk, `name`, `template` null, `created_by` fk, `created_at`, `updated_at`, `deleted_at` null            | Index on `(workspace_id, updated_at desc, id)`, index on `created_by`, and trigram index `gin (name gin_trgm_ops)`. |
| `board_members`     | `board_id` fk, `user_id` fk, `role`                                                                                                 | Primary key `(board_id, user_id)`. Role check. Index on `user_id`.                                                  |
| `share_links`       | `id` uuid pk, `board_id` fk, `token_hash` bytea unique, `role`, `expires_at` null, `revoked_at` null, `created_by` fk, `created_at` | Role check. Indexes on `board_id` and `created_by`.                                                                 |
| `board_previews`    | `board_id` pk fk, `content_type` check `image/webp, image/png`, `data` bytea, `updated_at`                                          | `board_id` cascades from `boards`.                                                                                  |

### Board versions, comments, and notifications

| Table                   | Columns                                                                                                                                                             | Constraints and indexes                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Sync: `board_updates`   | `board_id` fk, `seq` bigserial, `data` bytea, `instance_id`, `created_at`                                                                                           | Primary key `(board_id, seq)`.                                                                                 |
| Sync: `board_snapshots` | `board_id` pk fk, `upto_seq`, `state` bytea, `object_count`, `updated_at`                                                                                           | `state` is zstd-compressed Yjs v1 data. `object_count >= 0`.                                                   |
| Sync: `board_versions`  | `id` uuid pk, `board_id` fk, `name`, `kind`, `state` bytea, `object_count`, `created_by` fk null, `created_at`                                                      | `kind` check `auto, manual, pre_restore`. Index on `(board_id, created_at desc, id)` and on `created_by`.      |
| `comment_threads`       | `id` uuid pk, `board_id` fk, `object_id` text null, `anchor_x`, `anchor_y`, `resolved_at` null, `created_by` fk, `created_at`                                       | Indexes on `board_id` and `created_by`.                                                                        |
| `comments`              | `id` uuid pk, `thread_id` fk, `author_id` fk, `body` check length at most 4000, `mentions` uuid[], `created_at`, `edited_at` null, `deleted_at` null                | Indexes on `thread_id` and `author_id`.                                                                        |
| `comment_reactions`     | `comment_id` fk cascade, `user_id` fk cascade, `reaction` check `thumbs_up, heart, tada, smile, thinking, eyes`, `created_at`                                       | Primary key `(comment_id, user_id, reaction)`. Index on `user_id`.                                             |
| `notifications`         | `id` uuid pk, `user_id` fk, `kind`, `board_id` fk, `thread_id` fk null, `comment_id` fk null, `ai_job_id` fk null, `actor_id` fk null, `read_at` null, `created_at` | `kind` check `mention, reply, ai_job`. Index on `(user_id, read_at, created_at desc)` and on each foreign key. |

### AI jobs

| Table          | Columns                                                                                                                                                                                                                                   | Constraints and indexes                                                                                                                                                                                                        |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ai_jobs`      | `id` uuid pk, `board_id` fk, `kind`, `status`, `progress` smallint, `stage`, `input` jsonb, `result` jsonb null, `changeset` jsonb null, `error` null, `attempts`, `requested_by` fk, `created_at`, `started_at` null, `finished_at` null | `kind` check `cluster, diagram, summary, critique, voice`. `status` check `queued, running, succeeded, failed, canceled, reverted`. `progress` from 0 to 100. Indexes on `(board_id, created_at desc, id)` and `requested_by`. |
| `ai_job_blobs` | `job_id` pk fk cascade, `content_type`, `data` bytea                                                                                                                                                                                      | `octet_length(data) <= 2097152`. Audio bytes are deleted when a job ends.                                                                                                                                                      |

## Ownership rules

- Sync reads `boards` to reject missing or soft-deleted boards. It does not write boards or memberships.
- Sync appends `board_updates`, writes `board_snapshots`, and writes `board_versions`.
- The API reads objects and versions only through the sync gRPC service. No object table exists.
- Foreign keys use `ON DELETE CASCADE` where child rows have no meaning without the parent.

## Related

- [Persistence architecture](../architecture/persistence.md)
- [Roles](roles.md)
- [Events](events.md)
