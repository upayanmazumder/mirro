# Architecture decision records

This folder records the decisions that shape Mirro, one decision per file.
Each record gives the context, the decision, its consequences, and the alternatives that the project rejected.
Read a record before you change the part of Mirro that it covers.

## Records

| ADR                                                    | Decision                                                         | Status   |
| ------------------------------------------------------ | ---------------------------------------------------------------- | -------- |
| [0001](0001-polyglot-services.md)                      | Split Mirro into polyglot services                               | Accepted |
| [0002](0002-yjs-with-rust-sync-server.md)              | Use Yjs with a Rust sync server                                  | Accepted |
| [0003](0003-snapshots-plus-updates.md)                 | Store boards as snapshots plus updates                           | Accepted |
| [0004](0004-any-instance-sync-with-valkey-fan-out.md)  | Let any sync instance serve any board, with Valkey fan-out       | Accepted |
| [0005](0005-ai-edits-as-crdt-transactions.md)          | Apply AI edits as CRDT transactions with changesets              | Accepted |
| [0006](0006-unversioned-api-for-evaluator-contract.md) | Keep the public HTTP API unversioned under `/api`                | Accepted |
| [0007](0007-custom-canvas-renderer.md)                 | Build a custom Canvas 2D renderer                                | Accepted |
| [0008](0008-secrets-in-cluster-repo.md)                | Keep secrets in the cluster repo, with noodle-cluster write-back | Accepted |
| [0009](0009-postgres-instead-of-object-storage.md)     | Store binary data in Postgres, not object storage                | Accepted |
| [0010](0010-client-rendered-spa.md)                    | Ship the web app as a client-rendered SPA on static Vercel       | Accepted |
| [0011](0011-transactional-outbox.md)                   | Publish events through a transactional outbox                    | Accepted |
| [0012](0012-access-refresh-token-model.md)             | Use short access tokens in memory and rotating refresh cookies   | Accepted |

## Format

Each record has these parts:

1. A title in the form `ADR NNNN: <decision>`.
2. A three-line summary.
3. Status, date, and related links.
4. `## Context`: the facts and constraints that forced a decision.
5. `## Decision`: what Mirro does.
6. `## Consequences`: what gets easier, what gets harder, and what to watch.
7. `## Alternatives rejected`: each option and the reason it lost.

## Add or change a record

- Add a new file with the next number and a kebab-case slug, for example `0013-short-name.md`.
- Add a row to the table above in the same pull request.
- Do not rewrite an accepted record to change its decision. Add a new record, and set the old status to `Superseded by NNNN`.
- Fix typos and broken links in place.

The security design and its tests are in the [threat model](../security/threat-model.md).
