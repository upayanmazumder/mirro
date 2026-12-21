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

Sync publishes local document and awareness frames through Valkey pub/sub.
The document channel is `mirro:board:{id}:doc` and the awareness channel is `mirro:board:{id}:awareness`.
Each payload starts with a 16-byte instance UUID.
The UUID is derived from `MIRRO_INSTANCE_ID`, so a restarted instance still drops its own echoes.
The events channel is `mirro:board:{id}:events` and carries JSON from the API outbox.
The notifications socket subscribes to `mirro:user:{id}:notifications` and forwards JSON events as tag 100 frames.

The registry subscribes to the board channels before it loads the board.
Messages received during the load stay buffered in the subscription queue.
After the load, the actor applies each buffered message in order.
Remote document updates use origin `remote` and broadcast to local sockets only.
The origin instance commits the row first, so a remote instance does not persist the update again.
Remote awareness updates use origin `remote` and broadcast to local sockets only.
Board events become tag 100 frames for every local connection.
A publish failure logs a warning and increments `mirro_sync_redis_publish_errors_total`.
Local sockets keep working while Valkey is down.

A subscription reconnects with exponential backoff from 500 ms up to 15 s.
After a reconnect, the actor runs catch-up immediately instead of waiting for the poll.
Each actor still reads durable updates every two seconds.
It skips updates from its own instance and applies remote updates without persisting them again.
It tracks all observed sequence numbers, including its own rows.
When a newer snapshot passes that watermark, the actor applies the snapshot first.
Yjs makes duplicate delivery idempotent.

The store and fan-out boundaries are injected traits.
Tests replace the store and fan-out with in-memory implementations or testcontainers Postgres and Valkey.
Readiness depends on Postgres, not Valkey.

## Mutations and changesets

Internal callers change a board through `ApplyMutations` and `RevertChangeset`.
Sync validates the whole batch before it applies any mutation.
It validates the object schema, field bounds, text length, order keys, and the 20,000 object limit.
`ApplyMutations` allocates a ULID when the object id is empty.
It allocates a fractional order key at the end when `z` is empty.
Sync sets `createdBy`, `createdAt`, and `updatedAt` on create and ignores caller values.
An update changes only the supplied fields and sets `updatedAt` to the current time.
`createdBy` and `createdAt` stay unchanged.
Identity, type, author, and timestamps are immutable to callers.
A null value clears `parent` or a connector endpoint.

All mutations in one request run in a single Yjs transaction with the request origin.
The response returns one object id per mutation in request order.
It also returns a changeset as JSON with `created`, `updated`, and `deleted` arrays.
`updated` records each changed field with `before` and `after` values.
`deleted` holds full object snapshots in the Yjs document schema.
Values use document strings such as `sticky` and `top`, not protobuf enum names.

`RevertChangeset` runs in one transaction with the request origin.
It re-creates deleted objects whose ids are absent.
It restores a field only when the current value still equals `after`.
A restored field sets `updatedAt` to the current time.
It deletes created objects that still exist.
The response counts `reverted` actions and `skipped_conflicts`.
A deleted id that exists, a changed field, or a missing created object counts as a conflict.

Both RPCs use the actor flush path.
Sync appends the merged update, commits it, then replies and broadcasts the update frame to local sockets.
A failed write returns an error and keeps the pending buffer for retry.
Validation failures map to catalog codes.
`validation_error` uses `InvalidArgument`.
`board_not_found` and `object_not_found` use `NotFound`.
`board_full` uses `FailedPrecondition`.

## Client undo

The browser uses `LOCAL_ORIGIN` for local edits.
Its UndoManager tracks only that origin and groups edits for 400 ms.
`AppUndoStack` in `apps/web/src/features/canvas/undo.ts` wraps this manager.
It records local edits and AI jobs as stack entries. Undoing an AI job calls the revert route.
The web realtime provider and presence rendering are not wired on `main` yet.

## Board document

`packages/board-model` owns the object model of the board document.
The web app edits objects only through its functions.
The sync service must apply the same rules when it changes objects.

- `doc.getMap("objects")` holds one Y.Map for each object, keyed by a ULID.
- Each object has `id`, `type`, `x`, `y`, `w`, `h`, `rotation`, `text` (Y.Text), `z`, `parent`, `style` (Y.Map), `createdBy`, `createdAt`, and `updatedAt`.
- `rotation` is in degrees, clockwise on screen, around the object center.
- `z` is a fractional-index key. A new object goes on top of the z order.
- A connector also has `from` and `to`. An attached endpoint follows the anchor of its object. A free endpoint uses its stored `x` and `y`.
- A connector box is the box of its path. A move of a shape updates the box of each attached connector in the same transaction.
- A delete of an object clears `parent` on its children. It also turns each attached connector end into a free end at the same point.
- Numbers stay inside the limits of the `BoardObject` schema in `api/public`. Text keeps at most 10,000 characters. A board holds at most 20,000 objects.
- Local edits use the origin `LOCAL_ORIGIN`. A patch that changes nothing writes nothing, so it adds no undo step.

`testdata/fractional-index.json` holds the shared key vectors.
The TypeScript package and the Rust port both pass them.
Run `pnpm --filter @mirro/board-model vectors` to generate the file again.

## Related

- [Realtime protocol](../reference/realtime-protocol.md)
- [Persistence](persistence.md)
- [Scaling](scaling.md)
