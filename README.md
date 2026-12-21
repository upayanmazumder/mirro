# Mirro

Mirro is a realtime collaborative whiteboard with an AI facilitator.
Teams use it for retrospectives, brainstorming, and system design sessions.
The [documentation index](docs/README.md) lists every page by reader.

- Live link: <https://mirro.upayan.dev>
- Organizer requirements and build decisions: [docs/project/requirements.md](docs/project/requirements.md)
- AI usage record: [docs/project/ai-usage.md](docs/project/ai-usage.md)

## Demo logins

The demo seed creates four users, one workspace named `Mirro demo`, and two boards: `Sprint 42 retro` from the retro template and `URL shortener design`.
All four users share the password `mirro-demo-2026`.
Production values set `MIRRO_SEED_DEMO=true` and the seed Job runs on each Helm release.

| Email                | Name           | Role      |
| -------------------- | -------------- | --------- |
| owner@mirro.demo     | Olive Owner    | owner     |
| editor@mirro.demo    | Eddie Editor   | editor    |
| commenter@mirro.demo | Cora Commenter | commenter |
| viewer@mirro.demo    | Vic Viewer     | viewer    |

The seed also creates the system user `mirro-ai@mirro.local` ("Mirro AI").
To seed locally, set `MIRRO_SEED_DEMO=true` and `MIRRO_DEMO_PASSWORD=mirro-demo-2026` in `.env`, then run `make seed`.

## Quick start

You need Docker with Compose v2, `mise`, `make`, `rustup`, and `openssl`.
Windows runs the same commands through WSL.
See [Local development](docs/guides/local-development.md) for the details.

```sh
make setup
make env
make dev
```

Open <http://localhost:5173>.
`make dev` starts the Compose stack with hot reload through Compose Watch.
`make env` writes `.env` once and fills each secret with a generated value.
`make stack` runs the hardened runtime images, `make down` stops the stack, and `make reset` deletes local data after a prompt.
`make help` lists every target.

## Feature status

The status below reflects code on `main` at the time of this page.
Each row links to the source or tests that support the claim.
"Partial" means one side of a feature is on `main` and the other is still in its issue branch.

| ID  | Requirement                                                         | Status on `main`                                                                                                                                                                                    | Evidence                                                                                                                                                                                                                                                                                                                                         |
| --- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M1  | Authentication, workspaces, boards, share links, and four roles     | Done. API and web pages exist.                                                                                                                                                                      | [API auth](services/api/internal/auth), [boards and members](services/api/internal/board), [share links](services/api/internal/sharelink), [role matrix test](services/api/internal/board/roles_test.go), [web auth](apps/web/src/features/auth), [web workspaces](apps/web/src/features/workspaces), [web boards](apps/web/src/features/boards) |
| M2  | Infinite canvas, six object types, selection, resize, per-user undo | Done. Canvas, tools, accessible object list, and undo stack exist.                                                                                                                                  | [board model](packages/board-model/src), [canvas](apps/web/src/features/canvas), [undo stack](apps/web/src/features/canvas/undo.ts), [objects panel](apps/web/src/features/canvas/ObjectsPanel.tsx)                                                                                                                                              |
| M3  | CRDT sync, presence, offline merge, 10+ concurrent editors          | Partial. Sync actors, WebSocket protocol, tickets, object routes, two-instance fan-out, and the evaluator smoke test exist. The browser realtime provider, presence, and offline store are pending. | [sync service](services/sync/src), [realtime tickets](services/api/internal/realtime), [object routes](services/api/internal/object), [convergence test](services/sync/tests/convergence.rs), [WebSocket test](services/sync/tests/ws.rs), [smoke script](scripts/eval-smoke.sh)                                                                 |
| M4  | Snapshots, compaction, versions, restore, 2,000 object load         | Partial. Append, flush, compaction, auto and manual versions, restore, and version routes exist. The browser History panel and the 2,000-object measurement are pending.                            | [compaction](services/sync/src/persist/compaction.rs), [versions](services/sync/src/persist/versions.rs), [restore](services/sync/src/board/restore.rs), [version routes](services/api/internal/version), [persistence notes](docs/architecture/persistence.md)                                                                                  |
| M5  | Object comments, mentions, notifications                            | Partial. Threads, comments, mention parsing, notifications, board events, and the notification page exist. The thread panel and live notification socket are pending.                               | [comments](services/api/internal/comment), [notifications](services/api/internal/notification), [events](docs/reference/events.md), [web notifications](apps/web/src/features/notifications)                                                                                                                                                     |
| M6a | Cluster sticky notes into labelled themes                           | Partial. Worker feature, job API, and revert exist. The AI panel is pending.                                                                                                                        | [cluster feature](services/ai-worker/src/mirro_worker/features/cluster.py), [AI jobs](services/api/internal/aijob), [cluster test](services/ai-worker/tests/test_cluster.py)                                                                                                                                                                     |
| M6b | Text to editable diagrams                                           | Partial. Worker feature, Graphviz layout, job API, and changeset revert exist. The AI panel is pending.                                                                                             | [diagram feature](services/ai-worker/src/mirro_worker/features/diagram.py), [Graphviz layout](services/ai-worker/src/mirro_worker/layout/graphviz.py), [diagram test](services/ai-worker/tests/test_diagram.py)                                                                                                                                  |
| M6c | Board summary with action items                                     | Partial. Worker feature, job API, and shared changeset revert exist. The AI panel is pending.                                                                                                       | [summary feature](services/ai-worker/src/mirro_worker/features/summary.py), [changesets](services/sync/src/board/changeset.rs), [summary test](services/ai-worker/tests/test_summary.py)                                                                                                                                                         |
| G1  | PNG, SVG, and PDF export, retro and user journey templates          | Partial. Templates exist in the catalog, the API serves them, and board creation applies them. The export dialog is pending.                                                                        | [templates](catalog/templates), [generated template constants](packages/board-model/src/templates.gen.ts), [template route](api/public/paths/templates.yaml)                                                                                                                                                                                     |
| G2  | Smooth pan with 2,000 objects                                       | Partial. The renderer uses viewport culling with rbush and a size-bounded bitmap cache. The browser pan measurement is pending.                                                                     | [renderer](apps/web/src/features/canvas/renderer.ts), [bitmap cache](apps/web/src/features/canvas/bitmap-cache.ts), [camera tests](apps/web/src/features/canvas/camera.test.ts), [benchmarks page](docs/operations/benchmarks.md)                                                                                                                |
| B1  | Voice to sticky notes                                               | Partial. Worker voice feature, WebM and Ogg upload, Whisper transcription, and sticky layout exist. The browser recorder is pending.                                                                | [voice feature](services/ai-worker/src/mirro_worker/features/voice.py), [transcription](services/ai-worker/src/mirro_worker/clients/transcription.py), [voice tests](services/ai-worker/tests/test_voice.py)                                                                                                                                     |
| B2  | AI design critique as comments                                      | Partial. Worker critique feature, internal thread routes, and revert exist. The panel that displays threads is pending.                                                                             | [critique feature](services/ai-worker/src/mirro_worker/features/critique.py), [critique tests](services/ai-worker/tests/test_critique.py), [internal routes](api/internal/paths/boards_{board_id}_threads.yaml)                                                                                                                                  |
| B3  | Realtime across two sync instances                                  | Done. Two sync services share Valkey pub/sub and recover missed messages by sequence catch-up.                                                                                                      | [Valkey fan-out](services/sync/src/fanout/valkey.rs), [fan-out test](services/sync/tests/fanout.rs), [Compose](deploy/compose/compose.yaml), [production values](deploy/helm/mirro/values-prod.yaml)                                                                                                                                             |

## Roles

Board access uses four roles: owner, editor, commenter, and viewer.
The API resolves the board role from `board_members`, then from `workspace_members`.
A non-member gets 404 so the server does not reveal whether a board exists.
A member without the capability gets 403.
Sync enforces the capabilities in the signed WebSocket ticket.

| Capability                                       | owner | editor | commenter | viewer |
| ------------------------------------------------ | ----- | ------ | --------- | ------ |
| Read the board and send a presence cursor        | yes   | yes    | yes       | yes    |
| Edit the document                                | yes   | yes    | no        | no     |
| Comment, mention, and resolve threads            | yes   | yes    | yes       | no     |
| Run or revert AI jobs, save or restore versions  | yes   | yes    | no        | no     |
| Manage share links and members, rename the board | yes   | no     | no        | no     |
| Delete the board                                 | yes   | no     | no        | no     |

See [Roles](docs/reference/roles.md) for the full matrix and the server checks.

## Evaluator test hooks

Set `MIRRO_EVAL_HOOKS_ENABLED=true` in `.env` or in the chart `config:` block to enable `POST /api/eval/session`.
Production values already set it to `"true"` for the evaluation period.
With the flag off, the route returns 404.

The route creates one isolated workspace, one board, four users, and four API tokens in one transaction.
The response has exactly five fields: `board_id`, `owner_token`, `editor_token`, `commenter_token`, and `viewer_token`.
Tokens start with `mro_` and expire after 24 hours.
The route is limited to 60 requests per minute per IP.
An hourly cleanup deletes eval workspaces older than 48 hours.

```sh
curl -s -X POST http://localhost:8080/api/eval/session
```

Run the contract smoke test against a running stack:

```sh
make smoke BASE_URL=http://localhost:8080
```

The script creates 50 objects with 25 parallel requests from the owner and editor.
It patches 10 objects and checks that viewer and commenter writes return 403 and an anonymous request returns 401.
Then it lists all 50 objects.
See [HTTP API](docs/reference/http-api.md) and the [exact evaluator contract](docs/project/requirements.md#6-exact-evaluator-api-contract) for routes and response shapes.

## AI providers

The AI worker supports three providers through `MIRRO_LLM_PROVIDER`:

- `fixture` is the default in `.env.example`. It uses a pydantic-ai `FunctionModel` with deterministic outputs built from the request. Use it for local development, CI, and end-to-end tests.
- `google` uses `GoogleModel` and needs `MIRRO_LLM_MODEL` and `MIRRO_LLM_API_KEY`.
- `openai-compatible` uses `OpenAIChatModel` and needs `MIRRO_LLM_MODEL` and `MIRRO_LLM_BASE_URL`. Point it at a local Ollama server with the `ollama` Compose profile.

The worker checks its provider settings at startup and fails when a required variable is missing.
Every agent uses structured output, has no tools, and receives board text only in the user message.
The production values file selects `google` with model `gemini-2.5-flash`.
See [Configuration](docs/reference/configuration.md) and [AI facilitator](docs/architecture/ai-facilitator.md).

## Deployment

The web app is a static React SPA on Vercel at `mirro.upayan.dev`.
The browser calls `https://api-mirro.upayan.dev` and `wss://sync-mirro.upayan.dev` directly.
A Vercel rewrite carries evaluator calls from `/api/*` to the API.

The API, sync service, AI worker, Postgres, and Valkey run on the k3s cluster through one Helm chart in `deploy/helm/mirro`.
A merge to `main` builds and signs three images in GHCR.
Argo CD Image Updater commits the new digests to `values-prod-images.yaml` as `noodle-cluster`.
Argo CD syncs the chart, runs the migration init container, and runs the seed Job when enabled.

Production secrets live only in SOPS in the cluster repository.
This repository holds no secret values.
See [Deployment](docs/guides/deployment.md), [Capacity](docs/operations/capacity.md), and [Runbook](docs/operations/runbook.md).

## Repository map

- `apps/web/`: React 19, TypeScript, Vite, TanStack Router, and Canvas 2D whiteboard.
- `packages/board-model/`: shared object model, geometry, changesets, fractional index, and templates.
- `api/`: public and internal OpenAPI 3.1 contracts.
- `proto/`: the internal `BoardSync` gRPC contract.
- `services/api/`: Go control plane for auth, workspaces, boards, comments, AI jobs, versions, and object routes.
- `services/sync/`: Rust Yjs sync server with WebSocket, gRPC, persistence, and Valkey fan-out.
- `services/ai-worker/`: Python async worker for AI jobs and voice notes.
- `catalog/`: shared errors, capabilities, configuration, and templates.
- `deploy/`: Docker Compose files and the Helm chart.
- `docs/`: project, architecture, guides, reference, operations, and security pages.
- `scripts/`: environment generation and the evaluator smoke test.

Read [ARCHITECTURE.md](ARCHITECTURE.md) for the service diagram and key trade-offs.
Read [Contributing](docs/guides/contributing.md) before you open a pull request.
