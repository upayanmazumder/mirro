# HTTP API

Read the split OpenAPI files in `api/public` for the public contract.
Read `api/internal` for worker routes and internal token security.
Change a source schema, then run `make gen` to update all clients.

## Files and ownership

Each path item has one file under `paths/`.
Reusable schemas, parameters, responses, and security schemes live under `components/`.
`api/redocly.yaml` validates both APIs.
Every operation declares one feature tag and its `x-consumers`.

| Tag            | Go package              |
| -------------- | ----------------------- |
| health, config | `internal/httpapi`      |
| auth           | `internal/auth`         |
| oauth          | `internal/oauth`        |
| workspace      | `internal/workspace`    |
| board          | `internal/board`        |
| sharelink      | `internal/sharelink`    |
| realtime       | `internal/realtime`     |
| object         | `internal/object`       |
| version        | `internal/version`      |
| comment        | `internal/comment`      |
| notification   | `internal/notification` |
| aijob          | `internal/aijob`        |
| eval           | `internal/eval`         |

The tags use singular Go package names, not plural resource names.
The generated strict server requires handlers for each operation.
`RealtimeEvent` is a discriminated union under `components/schemas`.
`GET /api/config` references it through `x-realtime-events` so generators retain it.

## Authentication

Public resource routes accept an access JWT or an `mro_` evaluator token in `Authorization: Bearer`.
Signup, login, GitHub and Google redirects, health, config, and evaluator session creation do not require a token.
The evaluator session route exists only when eval hooks are enabled.
Refresh and logout use the `mirro_refresh` cookie and require an allowed `Origin`.
The cookie is HttpOnly, Secure, SameSite Strict, and scoped to `/api/auth`.
The internal API requires `X-Mirro-Internal-Token` and is not public.
Board access failures return 404 for non-members and 403 for members without the required capability.

## Lists

Paginated lists accept an opaque `cursor`, `limit` from 1 to 200, and an operation-specific `sort` enum.
The default limit is 50.
The response is `{items, next_cursor}` with a null cursor on the last page.
The server uses keyset ordering with an id tie-breaker.
A cursor is bound to its sort order and filters.
List filters are typed in each path file.
The evaluator object list is an exception and always returns `{objects}` without pagination.

## Idempotency

Operations with `x-idempotent: true` accept an optional UUID `Idempotency-Key` header.
Use one key per user action and reuse it for retries for up to 24 hours.
The same key and request return the stored status and body with `Idempotent-Replayed: true`.
A key with different input returns 422 `idempotency_key_mismatch`.
An in-flight replay returns 409 `idempotency_in_progress` and `Retry-After: 1`.
The header stays optional for evaluator compatibility.

## Errors

Error responses use `{error: {code, message, details?, request_id}}`, except for readiness.
Readiness returns `{status, dependencies}` with typed `postgres`, `valkey`, and `sync` dependency states.
Each state is `ok` or `unavailable`.
It returns 200 when all dependencies are ready and 503 otherwise.
Both statuses use the same response shape.
`details` contains typed field errors.
The [error catalog](errors.md) owns status codes and display messages.
Clients map `code` to that catalog and do not display a server-supplied message.
Unexpected causes remain in server logs with the request id.

## Workspace appearance and profiles

Workspace owners can change the name, icon, and color with `PATCH /api/workspaces/{workspace_id}`.
An omitted field stays unchanged. Set `icon` to null to clear it.
Workspace owners can delete a workspace with `DELETE /api/workspaces/{workspace_id}`.
This removes its boards, comments, versions, and members, and closes open boards.
`PATCH /api/me` changes your name and photo link.
Photo links must use HTTPS. Set `avatar_url` to null to clear the photo.
`GET /api/me/preferences` returns your theme, contrast, and `saved`. With nothing saved, both values are `system` and `saved` is false.
`PUT /api/me/preferences` saves both values. At sign-in the web app uses saved values. Otherwise it saves the look of the device.

## Board previews and deletion

Editors can upload a PNG or WebP preview with `PUT /api/boards/{board_id}/preview`.
The image must contain 1 to 262144 bytes.
Members can fetch it with `GET` on the same path.
Previews use `Cache-Control: private, max-age=60`.
The quoted ETag contains the update time in Unix milliseconds.
Send it in `If-None-Match` to receive 304 when the preview has not changed.
Board responses include `preview_updated_at`, or null before the first upload.

Owners can restore a deleted board within 30 days with `POST /api/boards/{board_id}/restore`.
An active board returns 409 `board_not_deleted`. An expired deletion returns 404.

## Comment reactions and notifications

Members who can write comments can add or remove their own reactions with
`PUT` or `DELETE /api/comments/{comment_id}/reactions/{reaction}`.
Both operations are idempotent.
Comments include nonzero reaction counts and whether the current user reacted.
Reactions appear in this order: thumbs up, heart, party, smile, thinking, eyes.
Changes publish `comment.updated` so other members can fetch the new counts.
Notifications include the board name and the actor name, or null when no actor is available.
A deleted comment keeps its place in the thread with `deleted_at` set, an empty `body`, and no `mentions`.
Reply notifications go only to earlier thread participants who can still read the board.

## Web Push

`GET /api/notifications/push` returns `enabled` and the VAPID `public_key`. When `MIRRO_VAPID_PRIVATE_KEY` is empty, `enabled` is false and `public_key` is null.
`POST /api/notifications/push/subscriptions` saves a browser subscription and returns 503 when push is off.
The API accepts only https endpoints on `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com`, `*.push.apple.com`, and `web.push.apple.com`, so a subscription cannot send requests to an internal address.
`POST /api/notifications/push/unsubscribe` removes your subscription with that endpoint.
A push holds a fixed title, a short text for its kind, and the board path. It holds no board name, person name, or comment text, because the notification can stay on screen after sign-out.
The web app ends the browser subscription at sign-out.

## Generation

`make gen` runs catalog generation before bundling the public and internal specs.
It then generates the Go strict servers, TypeScript SDK, Zod schemas, query options, and Python internal models.
It copies bundled specs beside the Go generated packages for later embedding.
Generator versions are pinned in `.mise.toml`, workspace manifests, or the Makefile.
Generated files are committed.
`make contracts-check` lints the contracts, validates web consumers, regenerates outputs, and rejects drift.
The web consumer gate requires a production call to each web operation's SDK function or generated query or mutation options in `apps/web/src`.
The `browser` consumer marks navigation-only routes, such as OAuth redirects, which do not need SDK calls.
Worker-only and evaluator-only operations do not need web call sites.
The pending web operation list is empty.

## Saved version previews

`GET /api/boards/{board_id}/versions/{version_id}/objects` returns `{objects}`.
Any board reader can preview a saved version without restoring it.
A version from another board returns `version_not_found`.

## Evaluator invariants

There is no version prefix or response envelope.
`POST /api/eval/session` returns exactly five fields: `board_id`, `owner_token`, `editor_token`, `commenter_token`, and `viewer_token`.
Object creation returns 201 with `{id}` and a `Location` header.
The object GET returns `{objects: [...]}`.
Create and patch ignore unknown fields and validate the supported finite coordinates and text limits.
Object changes must use the same CRDT as browser changes.
The web app uses templates generated from the catalog. `GET /api/templates` serves the same catalog to evaluator clients. Board creation applies the template definitions through the sync service.
The catalog includes Retrospective, User journey, and Welcome to Mirro.
Sign-up and the first GitHub or Google sign-in create a personal workspace and a welcome board.
A welcome-board failure does not prevent sign-in.

## Related

- [Exact evaluator contract](../project/requirements.md#6-exact-evaluator-api-contract)
- [Roles](roles.md)
- [Realtime protocol](realtime-protocol.md)
- [Configuration](configuration.md)
