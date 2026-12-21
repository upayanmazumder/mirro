# ADR 0011: Publish events through a transactional outbox

The API writes every Valkey publish and stream entry as an `outbox` row in the same transaction as the data change.
A relay in each API replica reads unpublished rows, sends them, and marks them published.
An event goes out if and only if its data change commits.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0005](0005-ai-edits-as-crdt-transactions.md), [ADR 0012](0012-access-refresh-token-model.md), [events](../reference/events.md)

## Context

Many API writes must also notify other parts of Mirro:

- A comment create sends `comment.created` and `notification.created` to browsers.
- An AI job create adds an entry to the `mirro:ai-jobs` stream for the worker.
- A logout or a refresh-token reuse sends `session.revoked`, so every sync instance closes the sessions' sockets.
- A membership change sends `membership.changed`, so sync updates the connection's capabilities live.

Postgres and Valkey cannot commit together.
A publish after commit is lost if the process dies between the two steps.
A publish before commit can announce a change that then rolls back.

## Decision

- Add `outbox(id, kind, target, payload, created_at, published_at, attempts, last_error)`. `kind` is `publish` or `xadd`.
- Every Valkey publish or XADD that follows a DB change is an outbox row in the same transaction. The transaction runs `pg_notify('mirro_outbox')` before commit.
- `internal/platform/outbox` runs in every API replica. It wakes on `LISTEN mirro_outbox` or every second.
- The relay claims rows with `SELECT ... FOR UPDATE SKIP LOCKED LIMIT 100`, sends them, and sets `published_at`. A failure increments `attempts` and backs off.
- Only the API publishes JSON events, and always through the outbox. The sync server publishes only binary document and awareness frames.
- Consumers accept duplicates:
  - Browser events trigger idempotent refetches.
  - The worker treats a 409 from `start` as acknowledge.

## Consequences

- No event is lost after commit, and no event is sent for a rolled-back change.
- Delivery is at least once. Every consumer must handle duplicates.
- Delivery adds a small delay, usually one notify round trip.
- Several replicas run the relay safely because `SKIP LOCKED` gives each row to one relay.
- A metric for unpublished rows (`mirro_outbox_pending`) feeds an alert.
- A version restore spans sync and the API, so it is the one step outside this guarantee. A failed outbox insert there returns 500, and the UI refetches versions.

## Alternatives rejected

- **Publish after commit.** A crash between commit and publish loses the event with no trace.
- **Publish before commit.** Clients can see an event for data that never commits.
- **Postgres `LISTEN/NOTIFY` as the only bus.** Notifications are not durable, and the sync server and the worker already use Valkey.
- **Change data capture from the WAL.** It needs logical replication slots and another service for a small event volume.
