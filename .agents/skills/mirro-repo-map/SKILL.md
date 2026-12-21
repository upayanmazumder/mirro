---
name: mirro-repo-map
description: "Place Mirro code in its owning feature and preserve service, transport, and generated-code boundaries. Use before adding or moving modules."
---

# Mirro repository map

Read `AGENTS.md` and `docs/architecture/overview.md` first.
The directories below describe the approved layout, including later issues.

## Contracts and shared facts

- `api/public` and `api/internal` own HTTP schemas and realtime event payloads.
- `proto/mirro/sync/v1/sync.proto` owns BoardSync RPCs.
- `catalog` owns errors, capabilities, configuration, and board templates.
- `tools/codegen` derives language bindings and reference pages from catalogs.
- `testdata/fractional-index.json` owns shared ordering vectors.
- Never edit generated output directly. Change its source and run `make gen`.

## Go API

- `services/api/cmd/mirro-api/main.go` composes dependencies and subcommands.
- `internal/platform` owns configuration, storage connections, observability, and shared middleware.
- Feature packages own handlers, services, stores, SQL queries, and generated `db` code.
- Features include auth, oauth, workspace, board, sharelink, object, version, comment, notification, aijob, eval, and realtime.
- `internal/httpapi` composes feature handlers and maps errors.
- Features must not import `internal/httpapi`.
- `internal/authz` owns authorization. `internal/apperr` owns domain errors.
- `internal/internalapi` serves worker routes. `internal/syncclient` wraps BoardSync.
- Only the API owns relational metadata writes and goose migrations.

## Rust sync

- `services/sync/src/main.rs` composes dependencies.
- `ws` owns sockets, protocol parsing, and limits.
- `board` owns actors, schema, mutations, changesets, restore, and ordering.
- `persist` owns document updates, snapshots, compaction, and versions.
- `fanout.rs` owns Valkey fan-out. `grpc.rs` owns BoardSync transport.
- Only sync writes document updates, snapshots, and versions.

## Python worker

- `services/ai-worker/src/mirro_worker/app.py` composes dependencies.
- `queue` consumes jobs. `clients` wraps internal HTTP and BoardSync.
- `llm` owns agents, providers, and deterministic fixtures.
- `features` owns cluster, diagram, summary, critique, and voice behavior.
- `layout` owns grid and Graphviz placement. `gen` contains generated contracts.
- The worker changes boards through BoardSync and metadata through the internal API.

## Web and support

- `apps/web/src/app` owns providers and routing. Keep `routes` thin.
- `features` owns product behavior. Do not import another feature's internals.
- `ui` owns React Aria primitives. `lib` owns shared pure helpers.
- `api` owns the configured generated client and shared request wrappers.
- `packages/board-model` owns pure object, geometry, template, and changeset code.
- `deploy/compose` owns local stacks. `deploy/helm/mirro` owns the one Helm chart.
- `docs` owns progressive documentation. `scripts` owns setup and smoke entry points.

Load `modular-codebase-structure`, `file-size-and-cohesion`, and `imports-and-barrel-boundaries` before structural edits.
Keep composition at entry points. Use barrels only as package entry points.
