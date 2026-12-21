# Persistence

Postgres stores relational data and every durable board update, snapshot, and version.
Sync owns document writes. The API owns and runs the goose migrations.
Valkey is not a source of durable board content.

## Board loading and catch-up

`board_updates` stores Yjs v1 updates, the board id, a sequence, and the source instance.
`board_snapshots` stores a zstd-compressed Yjs v1 state and its `upto_seq` watermark.
Sync loads both in a repeatable-read transaction, so compaction cannot create a gap between reads.
It applies the snapshot, then later rows in sequence order.

Each loaded actor catches up every two seconds.
A snapshot ahead of its watermark is applied before the remaining rows.
Updates from the same instance are already in memory and are not reapplied.
Remote updates are broadcast locally but are not inserted again.

Appends serialize sequence allocation and commit with a per-board transaction advisory lock.
This prevents a later sequence from committing before an earlier sequence for the same board.
Without that order, a catch-up watermark could skip a slow concurrent commit.
A successful append does not advance the actor's catch-up watermark until it reads all preceding rows.

## Flush and compaction

The actor merges pending updates with `yrs::merge_updates_v1`.
It flushes every 100 ms or when the buffer reaches 256 KiB.
A socket receives the document echo only after the insert commits.
If persistence fails, the buffer remains pending and no successful echo is sent.
Clients keep unacknowledged edits and resend them during reconnect synchronization.

After a flush, sync compacts when there are more than 500 rows or more than 1 MiB of update data.
Compaction takes `pg_try_advisory_xact_lock(hashtextextended(board_id::text,0))`.
If another writer holds the lock, it skips this attempt.
Within one transaction, it merges the stored snapshot and rows, writes a level-3 zstd snapshot,
and deletes only rows through the new watermark.
The snapshot includes the object count.

## Versions and durability

`board_versions` stores compressed full state, name, kind, object count, and the optional author.
An active actor saves an automatic version every ten minutes after an edit.
The store keeps the latest 50 automatic versions per board and keeps manual versions.
Sync sends no event for automatic versions.

`SaveVersion` flushes pending changes before it writes the version and replies.
`GetObjects` reads through the same actor and catches up before returning the typed objects.
`ApplyMutations` and `RevertChangeset` flush pending changes and commit before they reply.
`RestoreVersion` catches up and flushes, then reads the version state.
It saves a `pre_restore` version named "Before restore".
Then it applies the restore in one Yjs transaction with origin `restore:{version_id}` and commits it before it replies.
SIGTERM flushes loaded actors before close code 1012, within a 20-second shutdown deadline.

## Relational writes

The API runs the shared migrations before it listens.
The [data model](../reference/data-model.md) describes relational metadata and the API-owned outbox.
Sync never runs migrations on startup and never writes API-owned metadata tables.

## Transactions

The API runs multi-statement writes with `postgres.InTx`.
The callback receives a `pgx.Tx` and creates its feature's sqlc queries with `db.New(tx)`.
The helper uses read committed isolation and retries SQLSTATE `40001` or `40P01` up to three times.
Keep external side effects outside the callback.
Write events to the outbox in the same transaction.

## Related

- [Data model](../reference/data-model.md)
- [Realtime sync](realtime-sync.md)
- [Realtime protocol](../reference/realtime-protocol.md)
