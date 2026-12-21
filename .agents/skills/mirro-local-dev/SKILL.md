---
name: mirro-local-dev
description: "Start, inspect, reset, and deploy the Mirro development stack through make, Compose Watch, optional profiles, and local k3d."
---

# Mirro local development

Read `docs/guides/local-development.md` and `docs/guides/local-kubernetes.md`.
Use Linux or macOS. Use WSL on Windows.
The scaffold and service issues add the commands below incrementally.

## Start and inspect

1. Run `make help` to inspect available commands.
2. Run `make setup` to install pinned tools and hooks for host development.
3. Run `make env` to create the gitignored `.env` once.
4. Run `make dev` for Compose Watch and hot reload.
5. Run `make logs` to inspect service output.
6. Run `make down` to stop the stack without deleting volumes.

`make dev` needs Docker, Docker Compose v2, and make.
It uses `deploy/compose/compose.yaml` and `compose.dev.yaml`.
`make stack` builds runtime images and waits for readiness without the development overrides.
Use it for evaluator smoke checks and end-to-end tests.
Never overwrite an existing `.env`. Never commit its contents.
The default AI provider is `fixture`. It needs no external model key.

## Services and ports

- Web: `127.0.0.1:5173` in development.
- API: `127.0.0.1:8080`.
- Sync: `127.0.0.1:8090` and `127.0.0.1:8091`.
- Postgres: `127.0.0.1:5432`. Valkey: `127.0.0.1:6379`.
- The two sync instances share the internal alias `sync`.
- The development web server proxies `/api` to the API service.

## Optional profiles

Use Compose's `tracing` profile for Jaeger v2 at `127.0.0.1:16686`.
Set `OTEL_EXPORTER_OTLP_ENDPOINT` in `.env` to the stack's OTLP endpoint.
Use the `ollama` profile for a local model at `127.0.0.1:11434`.
Run `make ollama-pull MODEL=qwen2.5:3b` to download the optional model.
Select `openai-compatible` and its base URL in `.env` when using Ollama.
Enable profiles through `COMPOSE_PROFILES=tracing,ollama make dev` as needed.

## Data and checks

- Run `make migrate` to apply migrations. Run `make seed` for demo data.
- `make reset` deletes local volumes after a y/N prompt. Obtain approval before deleting user data.
- Run the relevant `make web-check|api-check|sync-check|worker-check` target.
- Run `make contracts-check` after contract changes.
- Run `make smoke BASE_URL=http://localhost:8080` against the runtime stack.
- Run `make e2e` for the browser scenarios requested by the issue.

## Local Kubernetes

1. Run `make env` if `.env` does not exist.
2. Run `make k8s-local` to create k3d, build images, import them, and install Helm.
3. Use `mirro.localhost`, `api.mirro.localhost`, and `sync.mirro.localhost`.
4. Run `make smoke BASE_URL=http://api.mirro.localhost`.
5. Run `make k8s-local-down` only when local cluster deletion is approved.

Local Helm values disable autoscaling and retain two sync replicas.
The target creates `mirro-secrets` from `.env`, not from committed secret values.
Do not use the production context for local setup or resets.
