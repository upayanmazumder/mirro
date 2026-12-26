<p align="center">
  <img src="docs/assets/hero.svg" alt="Mirro. A realtime collaborative whiteboard with an AI facilitator." width="100%">
</p>

<p align="center">
  <a href="https://mirro.upayan.dev"><b>Live app</b></a> ·
  <a href="#test-logins">Test logins</a> ·
  <a href="#evaluator-test-hooks">Evaluator hooks</a> ·
  <a href="ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="#ai-usage-log">AI usage</a>
</p>

<p align="center">
  <a href="https://github.com/upayanmazumder/mirro/actions/workflows/ci.yml"><img src="https://github.com/upayanmazumder/mirro/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://github.com/upayanmazumder/mirro/actions/workflows/images.yml"><img src="https://github.com/upayanmazumder/mirro/actions/workflows/images.yml/badge.svg?branch=main" alt="Images status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-C93A1E" alt="MIT license"></a>
</p>

Mirro is an infinite canvas for retros, brainstorms, and system design sessions.
Many people edit one board at once through a Yjs CRDT, and offline edits merge on reconnect.
Mo, the AI facilitator, clusters notes, draws diagrams, and summarizes boards. Its edits sync to everyone and anyone can undo them.

## Test logins

Open <https://mirro.upayan.dev> in an incognito window and sign in.
All four accounts use the password `mirro-demo-2026`.

| Email                  | Name           | Role      | Can do                                  |
| ---------------------- | -------------- | --------- | --------------------------------------- |
| `owner@mirro.demo`     | Olive Owner    | owner     | Everything, including sharing and roles |
| `editor@mirro.demo`    | Eddie Editor   | editor    | Edit, comment, run and undo AI          |
| `commenter@mirro.demo` | Cora Commenter | commenter | Read and comment                        |
| `viewer@mirro.demo`    | Vic Viewer     | viewer    | Read only                               |

Choose the **Mirro demo** workspace, then open **Sprint 42 retro** or **URL shortener design**.
Use one incognito window per account to watch edits, cursors, and comments arrive live.
The server enforces each role. [Roles](docs/reference/roles.md) lists every capability.

## Feature status

Status on `main`, deployed at the live link. The [production check record](docs/project/submission.md) holds the commands and results.

| ID  | Requirement                                              | Status                                                                                                                 | Code                                                                                                                      |
| --- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| M1  | Auth, workspaces, boards, four server-side roles, shares | Verified live. Viewer and commenter writes get 403, anonymous 401, other boards 404.                                   | [auth](services/api/internal/auth), [boards](services/api/internal/board), [share links](services/api/internal/sharelink) |
| M2  | Infinite canvas, all shapes, select, resize, user undo   | Verified live. Six browser contexts edited at once.                                                                    | [canvas](apps/web/src/features/canvas), [board model](packages/board-model/src)                                           |
| M3  | CRDT sync, cursors, 10+ editors, offline merge           | Verified live with six browsers. Load test: 50 editors, p95 136 ms, no lost edits.                                     | [realtime](apps/web/src/features/realtime), [sync](services/sync/src)                                                     |
| M4  | Compaction, version history, restore, fast 2,000 objects | Live. Restore passes in the browser suite. A 2,000-object board was ready in 1,024 ms.                                 | [persist](services/sync/src/persist), [history](apps/web/src/features/history)                                            |
| M5  | Comments, mentions, notifications                        | Verified live. A mention gave the other user one unread notification.                                                  | [comments](apps/web/src/features/comments), [notifications](apps/web/src/features/notifications)                          |
| M6  | AI cluster, text to diagram, summary with actions        | Verified live. All three ran async, synced to a second browser, and undid for everyone.                                | [worker features](services/ai-worker/src/mirro_worker/features), [AI panel](apps/web/src/features/ai)                     |
| G1  | PNG, SVG, PDF export, retro and user journey templates   | PNG and SVG verified live. PDF export was blank. [PR #316](https://github.com/upayanmazumder/mirro/pull/316) fixes it. | [export](apps/web/src/features/canvas/export), [templates](catalog/templates)                                             |
| G2  | Smooth pan at 2,000 objects                              | p95 frame time 16.7 ms in Chromium, under the 20 ms target.                                                            | [renderer](apps/web/src/features/canvas/renderer.ts), [benchmarks](docs/operations/benchmarks.md)                         |
| B1  | Voice to sticky notes                                    | Verified live. Whisper transcribes, then Mo lays out the notes.                                                        | [voice](services/ai-worker/src/mirro_worker/features/voice.py)                                                            |
| B2  | AI design critique as comments                           | Verified live. Critique threads appear for everyone and undo removes them.                                             | [critique](services/ai-worker/src/mirro_worker/features/critique.py)                                                      |
| B3  | Realtime across two server instances                     | Two sync pods run live with Valkey pub/sub. A killed instance lost no edits in load test.                              | [fan-out](services/sync/src/fanout/valkey.rs)                                                                             |

## How it works

<p align="center">
  <img src="docs/assets/architecture.svg" alt="Mirro services: web app, Go API, two Rust sync instances, Python AI worker, Postgres, and Valkey." width="100%">
</p>

People, evaluator tests, and Mo all edit through one path.
Each board lives in one Yjs document inside a sync actor.
Sync commits every update to Postgres before any browser sees it.

<p align="center">
  <img src="docs/assets/edit-path.svg" alt="Canvas edits, REST calls, and AI jobs reach the same board actor, which commits to Postgres and then broadcasts." width="100%">
</p>

[ARCHITECTURE.md](ARCHITECTURE.md) covers conflict rules, storage, AI undo, the data model, and the trade-offs.

## Evaluator test hooks

The hooks run only when `MIRRO_EVAL_HOOKS_ENABLED=true`. Production sets it. With the flag off, the route returns 404.

| Route                                       | Result                                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `POST /api/eval/session`                    | `201` with `board_id`, `owner_token`, `editor_token`, `commenter_token`, and `viewer_token`. |
| `GET /api/boards/{board_id}/objects`        | `200` with `{"objects": [{"id", "type", "x", "y", "w", "h", "text", ...}]}`.                 |
| `POST /api/boards/{board_id}/objects`       | `201` with `{"id"}`. `type` is `sticky`, `rect`, `ellipse`, `text`, `connector`, or `frame`. |
| `PATCH /api/boards/{board_id}/objects/{id}` | `200` with the updated object. Send only the fields to change.                               |

Send `Authorization: Bearer <token>` and `Content-Type: application/json`.
Every write goes through the same CRDT as the canvas, so open browsers update live.
Tokens start with `mro_` and expire after 24 hours. The session route allows 60 requests per minute per IP.

```sh
curl -s -X POST https://mirro.upayan.dev/api/eval/session
scripts/eval-smoke.sh https://mirro.upayan.dev
```

The smoke script sends 50 creates with 25 in parallel from two roles and patches 10 objects.
It checks the 403 and 401 answers, then lists all 50 objects.
See the [HTTP API](docs/reference/http-api.md) and the [exact evaluator contract](docs/project/requirements.md#6-exact-evaluator-api-contract).

## Run it locally

You need Docker with Compose v2, `make`, `mise`, `rustup`, and `openssl`. Windows uses WSL.

```sh
make setup   # install pinned tools and dependencies
make env     # write .env from .env.example with generated secrets
make dev     # start every service with hot reload
```

Open <http://localhost:5173>.
[`.env.example`](.env.example) lists every variable and holds no secret values.
Set `MIRRO_SEED_DEMO=true` and `MIRRO_DEMO_PASSWORD=mirro-demo-2026` in `.env`, then run `make seed` for the demo accounts.
`MIRRO_LLM_PROVIDER=fixture` gives deterministic AI output with no API key.
Production uses Groq through `openai-compatible`.

| Command      | Job                                              |
| ------------ | ------------------------------------------------ |
| `make stack` | Run the hardened runtime images                  |
| `make test`  | Run every unit and integration suite             |
| `make e2e`   | Run the Playwright browser suite on `make stack` |
| `make load`  | Run the load scenarios S1 to S3                  |
| `make down`  | Stop the stack and keep the data                 |
| `make help`  | List every target                                |

[Local development](docs/guides/local-development.md), [Configuration](docs/reference/configuration.md), and [Testing](docs/guides/testing.md) hold the details.

## AI usage log

AI agents wrote most of the code, tests, and first drafts of the docs inside the build window. The author directed and checked the work.

| Step              | AI help                                                                | Human check                                                              |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Scope and plan    | Drafted the issue plan from the brief                                  | The author set scope, priorities, stack, and every cut                   |
| Web app           | Claude built `apps/web` and `packages/board-model` through Claude Duet | The author reviewed each pull request and its CI result                  |
| API, sync, worker | omp task agents built the Go, Rust, and Python services and contracts  | Lint, type, coverage, and contract gates ran with no model in the loop   |
| Deployment        | Agents wrote the Helm chart and CI workflows                           | The author holds every credential. Secrets live only in SOPS outside Git |
| Production checks | GPT-based agents ran the authorized smoke and browser checks           | The author owns the submission and the walkthrough                       |

The full record is in [AI usage](docs/project/ai-usage.md).

## Documentation

| Read this                                                                                               | For                                              |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| [ARCHITECTURE.md](ARCHITECTURE.md)                                                                      | Services, CRDT conflicts, storage, AI undo, data |
| [Requirements](docs/project/requirements.md)                                                            | The brief, the evaluator contract, and decisions |
| [Realtime sync](docs/architecture/realtime-sync.md) and [persistence](docs/architecture/persistence.md) | The sync protocol and board storage              |
| [AI facilitator](docs/architecture/ai-facilitator.md)                                                   | Jobs, agents, layout, and undo for everyone      |
| [Benchmarks](docs/operations/benchmarks.md)                                                             | Load tests and browser performance               |
| [Deployment](docs/guides/deployment.md) and [runbook](docs/operations/runbook.md)                       | Vercel, Kubernetes, GitOps, and operations       |
| [Threat model](docs/security/threat-model.md)                                                           | Assets, trust boundaries, and controls           |
| [Decision records](docs/adr/README.md)                                                                  | Why each main design choice was made             |
| [Contributing](docs/guides/contributing.md)                                                             | Issues, branches, checks, and pull requests      |

The [documentation index](docs/README.md) lists every page.

## Repository layout

```text
apps/web/             React 19 SPA with a Canvas 2D renderer
packages/board-model/ Shared object model, geometry, and fractional index
services/api/         Go control plane: auth, roles, comments, AI jobs
services/sync/        Rust Yjs server: WebSocket, gRPC, storage, fan-out
services/ai-worker/   Python worker: AI agents and voice notes
api/  proto/          OpenAPI and gRPC contracts, the source of generated code
catalog/              Shared errors, capabilities, configuration, templates
deploy/               Docker Compose files and the Helm chart
docs/                 Project, architecture, guides, reference, operations
```

Mirro is released under the [MIT license](LICENSE).
