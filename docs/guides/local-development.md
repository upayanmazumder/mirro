# Local development

This guide shows how to run Mirro on your computer with Docker Compose.
Contributors read it before their first change.

## Tools

Install these tools before you start:

- Docker Engine or Docker Desktop with Compose v2.
- `make` and `openssl`.
- `mise` from <https://mise.jdx.dev>. It installs the pinned versions in `.mise.toml`.
- `rustup`. `make setup` uses `rust-toolchain.toml` to select Rust 1.97.1.

Windows users run the same commands through WSL.

## First run

```sh
make setup
make env
make dev
```

`make setup` runs `mise install`, `rustup show`, `pnpm install --frozen-lockfile`, `uv sync --directory services/ai-worker`, installs the pinned helm-unittest plugin, and installs the lefthook hooks.
It fails with an install hint when `mise` or Docker Compose v2 is missing.

`make env` creates `.env` from `.env.example` once and never overwrites an existing file.
`scripts/env.sh` fills each empty secret with a random 32-byte base64 value.
It creates `MIRRO_ACCESS_TOKEN_KEY` as a base64-encoded Ed25519 PEM on one line and sets `MIRRO_DATABASE_URL` from the generated Postgres password.
The file is written with mode 0600 and is gitignored.
Delete `.env` and run `make env` again when you want fresh local secrets.

`make dev` runs Compose Watch on `deploy/compose/compose.yaml` plus `deploy/compose/compose.dev.yaml`.
It starts these containers:

| Service   | Host address            | Notes                                                                                |
| --------- | ----------------------- | ------------------------------------------------------------------------------------ |
| web       | <http://localhost:5173> | Vite dev server. Proxies `/api` to the api service.                                  |
| api       | <http://localhost:8080> | Public API. Runs `serve --migrate` so goose applies migrations under a session lock. |
| sync-a    | `127.0.0.1:8090`        | WebSocket and gRPC sync instance `sync-a`                                            |
| sync-b    | `127.0.0.1:8091`        | WebSocket and gRPC sync instance `sync-b`                                            |
| ai-worker | no host port            | Default provider is `fixture`                                                        |
| postgres  | `127.0.0.1:5432`        | Data in volume `pgdata`                                                              |
| valkey    | `127.0.0.1:6379`        | Data in volume `valkeydata`                                                          |

The two sync containers share the Compose network alias `sync`, so the api reaches port 50051 as `sync:50051`.
All host ports bind to loopback only.

Compose Watch syncs source files into the dev containers and rebuilds on dependency lock files.
The api dev target uses `air`, sync uses `watchexec`, the worker uses `watchfiles`, and the web target uses Vite.
If `.env` is missing, `make dev` runs `scripts/env.sh` first.

## Demo data

The default `.env` sets `MIRRO_SEED_DEMO=false`, so the stack starts without demo users.
To load the demo workspace and users, set these values in `.env`:

```sh
MIRRO_SEED_DEMO=true
MIRRO_DEMO_PASSWORD=mirro-demo-2026
MIRRO_EVAL_HOOKS_ENABLED=true
```

Then run `make seed`.
The seed is idempotent and creates `owner@mirro.demo`, `editor@mirro.demo`, `commenter@mirro.demo`, `viewer@mirro.demo`, the system user `mirro-ai@mirro.local`, the workspace `Mirro demo`, and the boards `Sprint 42 retro` and `URL shortener design`.
Empty demo boards get a filled retrospective and a URL shortener diagram.
Run the sync service before seeding. Seeding leaves existing board content unchanged.
The demo password is public by design.

Set `MIRRO_EVAL_HOOKS_ENABLED=true` to enable `POST /api/eval/session`.

## Optional profiles

### Tracing

Jaeger v2 runs under the `tracing` profile.
Start it with Compose, then set `OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318` in `.env` and restart the services.
The Jaeger UI is at <http://localhost:16686>.
The API exports traces with OTLP HTTP to `/v1/traces`.
The endpoint is optional, and an empty value disables the exporter.

```sh
docker compose --env-file .env -f deploy/compose/compose.yaml --profile tracing up -d jaeger
```

### Ollama

Ollama runs under the `ollama` profile.
Pull a model into it with:

```sh
make ollama-pull MODEL=qwen2.5:3b
```

To use it, set the worker variables in `.env` and restart the worker:

```sh
MIRRO_LLM_PROVIDER=openai-compatible
MIRRO_LLM_MODEL=qwen2.5:3b
MIRRO_LLM_BASE_URL=http://ollama:11434/v1
```

The profile starts Ollama at `127.0.0.1:11434` and stores models in the `ollama` volume.

## Common commands

| Command        | Effect                                                       |
| -------------- | ------------------------------------------------------------ |
| `make logs`    | Follow logs from all services and profiles.                  |
| `make down`    | Stop the stack and keep data volumes.                        |
| `make reset`   | Stop the stack and delete data volumes after a `y/N` prompt. |
| `make migrate` | Run goose migrations through the api image.                  |
| `make seed`    | Run the demo seeder when `MIRRO_SEED_DEMO=true`.             |
| `make gen`     | Regenerate code from catalogs, OpenAPI, and protobuf.        |
| `make stack`   | Run the hardened runtime images with health waits.           |
| `make smoke`   | Run the evaluator smoke test against `BASE_URL`.             |
| `make brand`   | Export the icons and share images from `design/brand`.       |

`make gen` writes committed generated files. Run it after you change anything in `catalog/`, `api/`, or `proto/`.
`make brand` needs `resvg` and `magick`. It rewrites `apps/web/public`, so commit the results.
The landing screenshots come from `pnpm --filter web run capture-landing` against a running stack with the demo seed.
It needs `magick` and `avifenc` too.
See [Testing](testing.md) for the check targets and [Configuration](../reference/configuration.md) for every variable.

## Several stacks at once

Each worktree can run its own stack. Give each one a different slot from 1 to 9 and a different Compose project name:

```sh
scripts/stack-ports.sh 3
COMPOSE_PROJECT_NAME=mirro-wt3 make e2e
COMPOSE_PROJECT_NAME=mirro-wt3 docker compose -f deploy/compose/compose.yaml down -v
```

Slot 3 serves the web app at `http://localhost:5203`. `make e2e` reads the web port from `.env`.
The script also sets the public URLs and allowed origins to match. Slot 0 restores the default ports.
Each Compose project builds its own images, about 2.6 GB of disk per stack.
Remove a project's images after its last run with `docker images --format '{{.Repository}}' | grep '^mirro-wt3-' | xargs -r docker rmi -f`.

## Related

- [Local Kubernetes](local-kubernetes.md)
- [Testing](testing.md)
- [Configuration](../reference/configuration.md)
- [Contributing](contributing.md)
