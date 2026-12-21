# ADR 0001: Split Mirro into polyglot services

Mirro runs as four parts: a TypeScript web app, a Go API, a Rust sync server, and a Python AI worker.
Each language serves the workload that its ecosystem handles best.
Shared contracts and code generation keep the four parts consistent.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0002](0002-yjs-with-rust-sync-server.md), [architecture overview](../architecture/overview.md)

## Context

The brief expects multiple services: a web client, a realtime sync server, persistence, an API, and an async AI worker.
See [requirements section 4](../project/requirements.md#4-required-architecture).
The user prefers Go, Rust, and Python for the backend (requirement U6).
The workloads are different:

- The API is request and response work with SQL, auth, and roles.
- The sync server holds many long-lived WebSocket connections and applies CRDT updates in memory.
- The AI worker runs embeddings, clustering, Graphviz layout, speech to text, and LLM calls.
- The web app is a canvas and must run in the browser.

## Decision

- **Web:** TypeScript with React and Vite, in `apps/web`.
- **API:** Go, in `services/api`. It owns auth, workspaces, boards, roles, comments, and AI job state.
- **Sync:** Rust, in `services/sync`. It owns the Yjs documents and the realtime protocol.
- **AI worker:** Python, in `services/ai-worker`. It consumes jobs from a Valkey stream.
- Each service owns its tables. Only the owner writes them.
- Contracts are the only shared surface:
  - OpenAPI 3.1 for HTTP (`api/public`, `api/internal`).
  - Protobuf for the internal BoardSync RPC (`proto/mirro/sync/v1`).
  - Catalogs for error codes, capabilities, configuration, and templates (`catalog/`).
- `make gen` generates the types for every language from these sources. CI fails when the generated files are out of date.

## Consequences

- Each service scales on its own. Sync and API scale on CPU. The worker scales on stream lag.
- A slow AI job cannot block a WebSocket or an HTTP request.
- Contributors need four toolchains. `.mise.toml` and `make setup` install them.
- A change to a contract touches several languages. Code generation and CI diff checks catch drift.
- CI runs four lint and test pipelines. Path filters skip the pipelines that a change does not touch.

## Alternatives rejected

- **One TypeScript service for everything.** The Python ecosystem for embeddings, clustering, and Whisper has no equal in Node. A single process also couples CRDT load to API load.
- **One Go service for everything.** The Yjs reference implementations are JavaScript and Rust (yrs). A Go port of the CRDT adds risk to the most critical path.
- **A Go monolith with a separate Python worker.** This keeps CRDT state in the API process. API deploys would then drop every WebSocket connection.
