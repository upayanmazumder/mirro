# Mirro

Mirro is a realtime collaborative whiteboard with an AI facilitator.
Teams use it for retrospectives, brainstorming, and system design sessions.
The [documentation index](docs/README.md) lists every page by reader.

- Live link: <https://mirro.upayan.dev>
- Organizer requirements and build decisions: [docs/project/requirements.md](docs/project/requirements.md)
- AI usage record: [docs/project/ai-usage.md](docs/project/ai-usage.md)

## Demo logins

Production contains the `Mirro demo` workspace and the boards `Sprint 42 retro` and `URL shortener design`.
The seed hook completed through Argo CD, and the owner account signed in through the live web app.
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

The table describes the implementation on `main`.
[Production checks](docs/project/submission.md) separate verified behavior from checks that remain open.
The browser end-to-end suite and performance measurements remain in issue #37.

| ID  | Requirement                                                 | Status                                                                                                               | Evidence                                                                                                                                                               |
| --- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Authentication, workspaces, boards, share links, four roles | Production demo login and evaluator role checks passed.                                                              | [Auth](services/api/internal/auth), [boards](services/api/internal/board), [share links](services/api/internal/sharelink)                                              |
| M2  | Canvas tools, selection, resize, per-user undo              | Implemented. Six browser contexts created concurrent stickies. All six Objects panels converged after the panel fix. | [Canvas](apps/web/src/features/canvas), [board model](packages/board-model/src)                                                                                        |
| M3  | CRDT sync, presence, offline merge, concurrent editors      | Provider, presence, and IndexedDB storage exist. Production ticket upgrade and six concurrent edits passed.          | [Realtime](apps/web/src/features/realtime), [presence](apps/web/src/features/presence), [sync tests](services/sync/tests), [benchmarks](docs/operations/benchmarks.md) |
| M4  | Snapshots, compaction, versions, restore, 2,000-object load | Server and History panel exist. Browser performance measurements remain open.                                        | [Persistence](services/sync/src/persist), [restore](services/sync/src/board/restore.rs), [History](apps/web/src/features/history)                                      |
| M5  | Comments, mentions, notifications                           | Server routes, comment panels, and notification sockets exist. The production mention flow remains unchecked.        | [Comments](apps/web/src/features/comments), [notifications](apps/web/src/features/notifications)                                                                       |
| M6a | Cluster notes into labelled themes                          | Worker, job API, panel, and shared revert exist. See the live AI results.                                            | [Cluster](services/ai-worker/src/mirro_worker/features/cluster.py), [AI panel](apps/web/src/features/ai), [production checks](docs/project/submission.md)              |
| M6b | Text to editable diagrams                                   | Worker, Graphviz layout, panel, and shared revert exist. See the live AI results.                                    | [Diagram](services/ai-worker/src/mirro_worker/features/diagram.py), [production checks](docs/project/submission.md)                                                    |
| M6c | Board summary with action items                             | Worker, panel, and shared revert exist. See the live AI results.                                                     | [Summary](services/ai-worker/src/mirro_worker/features/summary.py), [production checks](docs/project/submission.md)                                                    |
| G1  | PNG, SVG, PDF export, and templates                         | Template routes and the export control exist. Live exports remain unchecked.                                         | [Templates](catalog/templates), [export control](apps/web/src/features/canvas)                                                                                         |
| G2  | Smooth pan with 2,000 objects                               | Viewport culling and a bounded bitmap cache exist. The browser measurement remains open.                             | [Renderer](apps/web/src/features/canvas/renderer.ts), [benchmarks](docs/operations/benchmarks.md)                                                                      |
| B1  | Voice to sticky notes                                       | Recorder, uploads, Whisper transcription, and worker layout exist. See the live AI results.                          | [Voice recorder](apps/web/src/features/ai/VoiceRecorder.tsx), [voice worker](services/ai-worker/src/mirro_worker/features/voice.py)                                    |
| B2  | Design critique as comments                                 | Worker, comment panels, internal thread routes, and shared revert exist. See the live AI results.                    | [Critique](services/ai-worker/src/mirro_worker/features/critique.py), [comments](apps/web/src/features/comments)                                                       |
| B3  | Realtime across two sync instances                          | Two production sync pods run. Local load and failover scenarios converged.                                           | [Fan-out](services/sync/src/fanout/valkey.rs), [benchmarks](docs/operations/benchmarks.md)                                                                             |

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
The production values file selects `google`.
The [configuration reference](docs/reference/configuration.md) records the verified stable Flash model.
See [Configuration](docs/reference/configuration.md) and [AI facilitator](docs/architecture/ai-facilitator.md).

## Deployment

The web app is a static React SPA on Vercel at `mirro.upayan.dev`.
The browser calls `https://api-mirro.upayan.dev` and `wss://sync-mirro.upayan.dev` directly.
A Vercel rewrite carries evaluator calls from `/api/*` to the API.

The API, sync service, AI worker, Postgres, and Valkey run on the k3s cluster through one Helm chart in `deploy/helm/mirro`.
A merge to `main` builds and signs three images in GHCR.
Argo CD Image Updater commits the new digests to `values-prod-images.yaml` as `noodle-cluster`.
Argo CD syncs the chart, runs the migration init container, and runs the seed Job when enabled.

The production evaluator smoke passed against both the API host and the Vercel rewrite.
Argo CD reported `mirro` Synced and Healthy after its seed hook succeeded.
The [production check record](docs/project/submission.md) holds the commands, results, and remaining checks.
The repository and GHCR images stay private until the author explicitly authorizes submission.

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
