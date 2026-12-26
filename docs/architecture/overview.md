# Architecture overview

This page describes the Mirro services, their ports, and the path of a request.
Read it before the other architecture pages.
The short service diagram is in [ARCHITECTURE.md](../../ARCHITECTURE.md).

## Services

| Service   | Technology                                                                             | Responsibility                                                                                                                                                                 |
| --------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web       | React 19, TypeScript, Vite, TanStack Router, Canvas 2D                                 | Auth, workspace and board pages, canvas renderer, Objects panel, undo stack.                                                                                                   |
| API       | Go 1.27, `net/http`, generated strict server, pgx, valkey-go                           | Accounts and sessions, workspaces, boards, share links, members, roles, object routes, versions, comments, notifications, AI job control, realtime tickets, evaluator session. |
| Sync      | Rust 1.97, tokio, axum, yrs 0.28, tonic, sqlx                                          | One board actor per loaded board, WebSocket protocol, awareness, persistence, compaction, versions, changesets, Valkey fan-out.                                                |
| AI worker | Python 3.14, pydantic-ai, fastembed, scikit-learn, Graphviz, faster-whisper, valkey-py | Consume job streams, cluster notes, draw diagrams, summarize boards, write critique threads, transcribe voice notes.                                                           |
| Postgres  | Postgres 18                                                                            | Relational state, board updates, snapshots, versions, AI audio blobs.                                                                                                          |
| Valkey    | Valkey 8                                                                               | Pub/sub fan-out, job streams, rate limits, caches.                                                                                                                             |

## Ports and health endpoints

| Service   | Port  | Purpose                                                                                 |
| --------- | ----- | --------------------------------------------------------------------------------------- |
| api       | 8080  | Public `/api/*` routes and `/api/health/live`, `/api/health/ready`                      |
| api       | 8081  | Internal `/internal/*` routes. Only the AI worker may call them.                        |
| api       | 9090  | `/metrics`                                                                              |
| sync      | 8080  | WebSocket `/v1/boards/{board_id}`, `/v1/notifications`, `/health/live`, `/health/ready` |
| sync      | 50051 | gRPC `mirro.sync.v1.BoardSync`                                                          |
| sync      | 9090  | `/metrics`                                                                              |
| ai-worker | 8082  | `/health/live`, `/health/ready`                                                         |
| ai-worker | 9090  | `/metrics`                                                                              |

In local Compose, the two sync services, `sync-a` and `sync-b`, publish host ports 8090 and 8091 that map to container port 8080.
The web dev server listens on 5173 and proxies `/api` to the API on 8080.

## Request paths

A browser loads the static web app from Vercel or the local Vite server.
The app calls `GET /api/config` once to learn `api_url`, `sync_url`, and whether GitHub and Google sign-in are enabled.
It then calls the API origin directly with a bearer access token from memory.
The refresh cookie sits on `/api/auth` and requires an allowed origin.

For realtime, the app asks the API for a short-lived ticket.
It opens `/v1/boards/{board_id}?ticket=<jwt>` on sync and exchanges Yjs sync messages.
Sync loads the board from Postgres, subscribes to Valkey channels, and joins the board actor.
Edits flow as Yjs updates. Only the origin instance persists an update.

The API talks to sync only through gRPC `BoardSync`.
The AI worker talks to the API through `/internal` with `X-Mirro-Internal-Token` and to sync through the same gRPC service.
The API publishes JSON events through its outbox relay to Valkey.
Sync forwards board events and user notifications as tag 100 WebSocket frames.

## Health and readiness

- API `/api/health/live` returns 200 while the process runs.
- API `/api/health/ready` checks Postgres, Valkey, and the sync gRPC health service. It returns 200 only when all three are ready.
- Sync `/health/ready` checks Postgres through the store. Sync does not require Valkey for readiness, so local sockets keep working while pub/sub is down.
- AI worker `/health/ready` checks Valkey and the internal API.

## Related

- [Realtime sync](realtime-sync.md)
- [Persistence](persistence.md)
- [AI facilitator](ai-facilitator.md)
- [Scaling](scaling.md)
- [Security architecture](security.md)
- [HTTP API](../reference/http-api.md)
- [Realtime protocol](../reference/realtime-protocol.md)
- [ADR index](../adr/README.md)
