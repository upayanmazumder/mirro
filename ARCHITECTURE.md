# Architecture

Mirro separates the interactive canvas from the realtime document engine.
A Go API owns accounts, metadata, comments, and AI jobs.
A Rust sync service owns every board document and persists it to Postgres.
A Python worker runs AI jobs asynchronously and applies results through the same CRDT path as users.

The walkthrough asks three questions. Each has its own section:

- How the CRDT resolves a conflict: [Conflict semantics](#conflict-semantics).
- How snapshots and updates are stored: [Board storage](#board-storage).
- How an AI edit stays undoable for everyone: [AI jobs and undo](#ai-jobs-and-undo).

## Services

<p align="center">
  <img src="docs/assets/architecture.svg" alt="Mirro services: web app, Go API, two Rust sync instances, Python AI worker, Postgres, and Valkey." width="100%">
</p>

<details>
<summary>Text version of the service diagram</summary>

```mermaid
flowchart LR
  Browser["Web app (React SPA on Vercel)"] -- "HTTPS /api" --> API["API (Go)"]
  Browser -- "WSS /v1/boards, /v1/notifications" --> Sync["Sync (Rust)"]
  API -- "SQL" --> Postgres[("Postgres 18")]
  API -- "outbox relay, rate limits, lists" --> Valkey[("Valkey 8")]
  Sync -- "SQL" --> Postgres
  Sync -- "pub/sub doc, awareness, events" --> Valkey
  API -- "gRPC BoardSync" --> Sync
  Worker["AI worker (Python)"] -- "HTTP /internal" --> API
  Worker -- "gRPC BoardSync" --> Sync
  Worker -- "XREADGROUP streams" --> Valkey
  API -- "HTTPS OAuth" --> OAuth["GitHub and Google"]
  Worker -- "HTTPS model calls" --> LLM["LLM provider (Groq)"]
```

</details>

| Service   | Public port                                           | Other ports                                                              | Job                                                                                                         |
| --------- | ----------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Web       | 5173 (local, Vite)                                    | none                                                                     | Static SPA. Reads `/api/config` once at startup.                                                            |
| API       | 8080 `/api/*`                                         | 8081 `/internal/*`, 9090 `/metrics`                                      | Auth, workspaces, boards, share links, objects, versions, comments, notifications, AI job control, tickets. |
| Sync      | 8080 WebSocket `/v1/boards/{id}`, `/v1/notifications` | 50051 gRPC `BoardSync`, 9090 `/metrics`, `/health/live`, `/health/ready` | Board actors, Yjs documents, awareness, persistence, compaction, versions, fan-out.                         |
| AI worker | 8082 `/health/live`, `/health/ready`                  | 9090 `/metrics`                                                          | Consume Valkey streams, call the LLM, apply edits through BoardSync, create critique threads.               |
| Postgres  | 5432                                                  | none                                                                     | All durable relational state, board updates, snapshots, versions, AI audio blobs.                           |
| Valkey    | 6379                                                  | none                                                                     | Pub/sub fan-out, job streams, rate limits, caches. Never the only copy of board data.                       |

Ports 8081, 50051, and the datastore ports stay on the cluster network.
The Helm NetworkPolicies allow only the api and worker to call the sync gRPC port, and only the worker to call the API internal port.
Outbound HTTPS is limited to the api for GitHub and Google OAuth and Web Push, and to the worker for model calls.

## Request path

An evaluator or browser sends HTTP requests to the API with a bearer access token or an `mro_` API token.
The API resolves the token, validates the request against the bundled OpenAPI schema, calls `authz.Authorize`, and maps domain errors through the generated catalog.
Writes that change objects call the sync service through the generated Connect gRPC client.

The browser opens a WebSocket to sync with a 60-second ticket from the API.
The ticket carries the user id, session id, board id, scope, and capability names.
Sync enforces the origin allowlist before the upgrade and enforces the ticket signature and board scope on connect.
It never reads roles from Postgres on the socket path.

## Evaluator POST to browsers

Canvas edits, evaluator requests, and AI jobs reach the same board actor.

<p align="center">
  <img src="docs/assets/edit-path.svg" alt="Canvas edits, REST calls, and AI jobs reach the same board actor, which commits to Postgres and then broadcasts." width="100%">
</p>

```mermaid
sequenceDiagram
  participant E as Evaluator
  participant A as API
  participant S as Sync actor
  participant P as Postgres
  participant V as Valkey
  participant S2 as Second sync instance
  participant B as Browser
  E->>A: POST /api/boards/{board_id}/objects
  A->>A: Resolve token, validate body, authz.Authorize
  A->>S: gRPC ApplyMutations (origin api:{user_id})
  S->>S: Validate and apply mutation in one Yjs transaction
  S->>P: Append merged update to board_updates
  P-->>S: Commit
  S-->>A: object_ids and changeset
  A-->>E: 201 with {id} and Location
  S-->>B: Yjs update frame on local sockets
  S->>V: PUBLISH mirro:board:{id}:doc
  V-->>S2: Update with instance prefix
  S2-->>B: Yjs update frame on sockets attached to S2
  B->>B: Apply Yjs update and repaint
```

The API replies only after sync commits the update.
A browser receives the update only after that commit.
If Valkey loses a message, each loaded actor reads new `board_updates` rows every two seconds and catches up by sequence.
Duplicate delivery is safe because Yjs updates are idempotent.

## Conflict semantics

Each board is a `yrs::Doc`.
`doc.getMap("objects")` holds one Y.Map per object keyed by ULID.
Fields such as `x`, `y`, `w`, `h`, `rotation`, `z`, `parent`, `style`, `createdBy`, and timestamps are last-writer-wins Y.Map entries.
Yjs orders concurrent field writes by Lamport clock and then by client id, so every replica converges to the same value.
`text` is a Y.Text, so concurrent text edits merge at character level.
Deleting an object deletes its map entry. A delete beats a concurrent field update.
The `z` field is a fractional index key, so reordering one object does not rewrite its siblings.
A new object gets a key after the current top object.
Connectors store two endpoints. An attached endpoint follows the anchor of its object, and a free endpoint keeps its stored point.

The web app and sync use the same object rules.
`packages/board-model` owns the TypeScript model, and `services/sync/src/board` owns the Rust port.
Both implementations pass `testdata/fractional-index.json`.
Local browser edits use origin `LOCAL_ORIGIN`. An UndoManager tracks only that origin, so undo affects only this user's edits.

## Board storage

Postgres stores durable board content as snapshots plus incremental updates.

<p align="center">
  <img src="docs/assets/storage.svg" alt="One compressed snapshot per board plus a log of update rows. Compaction merges them into a new snapshot." width="100%">
</p>

- `board_updates` holds one row per merged batch with `board_id`, `seq`, Yjs bytes, and `instance_id`.
- `board_snapshots` holds one compressed Yjs state per board plus `upto_seq` and the object count.
- `board_versions` holds compressed full states for manual saves, pre-restore saves, and automatic versions.

Sync loads a snapshot and later update rows in one repeatable-read transaction.
Local updates buffer for at most 100 ms or 256 KiB.
Sync merges them with `yrs::merge_updates_v1`, inserts one row under a per-board transaction advisory lock, then broadcasts and echoes.
Compaction runs after a flush when there are more than 500 rows or more than 1 MiB of updates.
It takes an advisory lock, merges snapshot and rows into a zstd level-3 snapshot, and deletes only rows through the new watermark.
An active board saves an automatic version every ten minutes and keeps the latest 50 automatic versions.
Full details are in [Persistence](docs/architecture/persistence.md).

## AI jobs and undo

The API creates a job row, optional audio blob, and Valkey stream entry in one transaction through the outbox.
The worker consumes `mirro:ai-jobs` with concurrency two and `mirro:voice-jobs` with concurrency one.
It calls `start` and reports progress stages.
It reads the board through gRPC and runs a structured-output agent with no tools.
Then it lays out the result and applies mutations through `ApplyMutations` with origin `ai:{job_id}`.
Sync returns a changeset that lists created ids, changed fields with before and after values, and deleted objects.
The API stores the changeset on the job.

"Undo for everyone" calls `RevertChangeset`.
Revert re-creates deleted objects whose ids are absent and deletes created objects that still exist.
It restores a field only when the current value still equals the AI's `after` value.
Fields changed by another user are counted in `skipped_conflicts` and stay unchanged.
Each browser keeps `AppUndoStack` in `apps/web/src/features/canvas/undo.ts`.
The stack records local edits and AI entries. Undoing an AI entry calls the revert route.
See [AI facilitator](docs/architecture/ai-facilitator.md) and [ADR 0005](docs/adr/0005-ai-edits-as-crdt-transactions.md).

## Scaling

The API is stateless behind an HPA with two to four replicas.
The web app is static files on Vercel.
Sync can serve any board on any instance. Each instance loads the board, joins Valkey pub/sub, and applies remote updates without persisting them again.
The two-second catch-up poll recovers missed pub/sub messages from Postgres.
Sync runs two replicas to keep board connections available during a rollout.
The AI worker scales on Valkey stream lag through KEDA, from one to two replicas.
Postgres and Valkey run in the same namespace as StatefulSets.
The production values set requests, limits, PodDisruptionBudgets, and rolling update settings.
See [Scaling](docs/architecture/scaling.md) and [Capacity](docs/operations/capacity.md).

## Data model

Board objects live only in the Yjs document. No object table exists.
The diagram shows the main tables and their keys. `outbox` and `idempotency_keys` stand alone.

```mermaid
erDiagram
  users ||--o{ sessions : "signs in"
  sessions ||--o{ refresh_tokens : rotates
  users ||--o{ api_tokens : owns
  users ||--o| user_preferences : sets
  users ||--o{ push_subscriptions : registers
  users ||--o{ workspace_members : joins
  workspaces ||--o{ workspace_members : has
  workspaces ||--o{ boards : contains
  boards ||--o{ board_members : grants
  users ||--o{ board_members : holds
  boards ||--o{ share_links : shares
  boards ||--o{ board_updates : logs
  boards ||--o| board_snapshots : compacts
  boards ||--o{ board_versions : saves
  boards ||--o| board_previews : shows
  boards ||--o{ comment_threads : has
  comment_threads ||--o{ comments : holds
  comments ||--o{ comment_reactions : gets
  users ||--o{ notifications : receives
  boards ||--o{ ai_jobs : runs
  ai_jobs ||--o| ai_job_blobs : uploads

  users {
    uuid id PK
    citext email UK
    bigint github_id UK
    text google_sub UK
    bool is_system
  }
  workspace_members {
    uuid workspace_id PK, FK
    uuid user_id PK, FK
    text role
  }
  boards {
    uuid id PK
    uuid workspace_id FK
    text name
    timestamptz deleted_at
  }
  board_members {
    uuid board_id PK, FK
    uuid user_id PK, FK
    text role
  }
  board_updates {
    uuid board_id PK, FK
    bigint seq PK
    bytea data
    text instance_id
  }
  board_snapshots {
    uuid board_id PK, FK
    bigint upto_seq
    bytea state
    int object_count
  }
  board_versions {
    uuid id PK
    uuid board_id FK
    text kind
    bytea state
  }
  comments {
    uuid id PK
    uuid thread_id FK
    text body
    uuid_list mentions
  }
  notifications {
    uuid id PK
    uuid user_id FK
    text kind
    timestamptz read_at
  }
  ai_jobs {
    uuid id PK
    uuid board_id FK
    text kind
    text status
    smallint progress
    jsonb changeset
  }
```

The API owns identity, sessions, tokens, idempotency keys, the outbox, workspaces, memberships, boards, and share links.
It also owns comment threads, comments, reactions, notifications, push subscriptions, previews, preferences, AI jobs, and audio blobs.
Sync owns `board_updates`, `board_snapshots`, and `board_versions`.
Goose migrations live in `services/api/migrations`. The API runs them under a Postgres session lock before it listens, or through an init container.
Every foreign key is indexed. Roles, kinds, and statuses have allowed-value constraints.
`notifications` has an index on `(user_id, read_at, created_at desc)` for the unread badge.
See [Data model](docs/reference/data-model.md) for every column.

## Trade-offs

- **Polyglot services.** Go fits the control plane, Rust fits the synchronous CRDT actor, and Python fits ML libraries. The cost is three toolchains and generated bindings. The benefit is a small, fast sync path without sharing memory across services. See [ADR 0001](docs/adr/0001-polyglot-services.md).
- **Yjs with a Rust server.** Yjs runs in the browser and has a mature CRDT model. The server converts the protocol to Rust through `yrs`. See [ADR 0002](docs/adr/0002-yjs-with-rust-sync-server.md).
- **Snapshots plus updates.** Appending one row per batch keeps writes small and preserves a sequence log for catch-up. Compaction bounds load time and storage. See [ADR 0003](docs/adr/0003-snapshots-plus-updates.md).
- **Any-instance sync with Valkey.** This deletes the need for sticky routing and supports rolling updates. The cost is a second delivery path and a catch-up poll. See [ADR 0004](docs/adr/0004-any-instance-sync-with-valkey-fan-out.md).
- **Postgres for binary data.** Board versions and voice blobs stay in Postgres, so the deployment has no object store. Voice blobs are deleted when the job ends. See [ADR 0009](docs/adr/0009-postgres-instead-of-object-storage.md).
- **Custom Canvas 2D renderer.** The renderer uses viewport culling with rbush and a bitmap cache. This avoids a production license and keeps redraws under direct control. See [ADR 0007](docs/adr/0007-custom-canvas-renderer.md).
- **Transactional outbox.** Events and job stream entries commit with the row that caused them. The relay can deliver duplicates, so consumers must be idempotent. See [ADR 0011](docs/adr/0011-transactional-outbox.md).
- **Client-rendered SPA.** The board is a realtime canvas with per-user data, so the app needs no server rendering. Static Vercel files avoid Functions and server cost. See [ADR 0010](docs/adr/0010-client-rendered-spa.md).
- **Unversioned HTTP API.** The evaluator contract fixes paths under `/api` with no version prefix. See [ADR 0006](docs/adr/0006-unversioned-api-for-evaluator-contract.md).

## Related pages

- [Architecture overview](docs/architecture/overview.md)
- [Realtime sync](docs/architecture/realtime-sync.md)
- [Persistence](docs/architecture/persistence.md)
- [AI facilitator](docs/architecture/ai-facilitator.md)
- [Scaling](docs/architecture/scaling.md)
- [Security architecture](docs/architecture/security.md)
- [Threat model](docs/security/threat-model.md)
- [Realtime protocol](docs/reference/realtime-protocol.md)
- [HTTP API](docs/reference/http-api.md)
- [Data model](docs/reference/data-model.md)
- [Events](docs/reference/events.md)
- [Architecture decision records](docs/adr/README.md)
- [Documentation index](docs/README.md)
