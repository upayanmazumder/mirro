# Realtime sync

Each loaded board has one actor and one Yjs document per sync instance.
The actor serializes socket traffic and internal RPC requests through a bounded queue.
Postgres holds the durable state. Valkey fan-out is a separate latency path.

## Document

`objects` is a root Y.Map keyed by object ULID.
Each object is a Y.Map with `id`, `type`, `x`, `y`, `w`, `h`, `rotation`, `text`, `z`,
`parent`, `style`, `createdBy`, `createdAt`, and `updatedAt`.
`text` is Y.Text. `style` is a Y.Map with `fill`, `stroke`, `fontSize`, and `align`.
Types are `sticky`, `rect`, `ellipse`, `text`, `connector`, and `frame`.
Connectors also carry `from` and `to` endpoint values.
Each endpoint has `objectId` or null, `anchor`, `x`, and `y`.
The root `meta` Y.Map holds `title` and `template`.

Each field is a last-writer-wins Y.Map entry.
Yjs orders concurrent writes by Lamport clock, then client id.
Y.Text merges edits at character level.
Deleting an object beats a concurrent field update.
Fractional `z` keys avoid rewriting sibling objects when an object moves in the order.
The Rust port of rocicorp fractional-indexing 4.0.0 passes the same
[`testdata/fractional-index.json`](../../testdata/fractional-index.json) vectors as the web package.

## Actor lifetime

The registry uses a DashMap with an async OnceCell for each board.
Concurrent callers share the same initial load.
The actor owns the document, awareness, local connections, and an mpsc queue of 1,024 commands.
It loads the snapshot first, then updates after the snapshot sequence in order.
Missing and soft-deleted boards are rejected.

Document updates have origin `ws:{connection_id}` for local sockets or `remote` for catch-up.
The actor buffers local updates for at most 100 ms or 256 KiB.
It merges the updates and commits one row before broadcasting the echo.
Broadcast queues share immutable encoded bytes rather than copying the update per recipient.
An idle actor flushes and unloads 60 seconds after its last connection leaves.
Service shutdown prevents new loads and flushes existing actors before closing sockets.

## Cross-instance recovery

Each actor reads durable updates every two seconds.
It skips updates from its own instance and applies remote updates without persisting them again.
It tracks all observed sequence numbers, including its own rows.
When a newer snapshot passes that watermark, the actor applies the snapshot first.
Yjs makes duplicate delivery idempotent.

The store and fan-out boundaries are injected traits.
I13 uses local fan-out and Postgres catch-up.
I14 adds Valkey subscriptions before board loading and sends document, awareness, and event frames.
Readiness depends on Postgres, not Valkey.

## Client undo

The browser uses `LOCAL_ORIGIN` for local edits.
Its UndoManager tracks only that origin and groups edits for 400 ms.
Per-user undo, the AI undo stack, and presence rendering belong to the web issues.

## Related

- [Realtime protocol](../reference/realtime-protocol.md)
- [Persistence](persistence.md)
- [Scaling](scaling.md)
