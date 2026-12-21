# ADR 0003: Store boards as snapshots plus updates

The sync server appends batched Yjs updates to Postgres and folds them into a compressed snapshot from time to time.
A board loads from its snapshot plus the updates after it.
Named versions are separate full copies, so restore does not depend on the update log.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0002](0002-yjs-with-rust-sync-server.md), [ADR 0009](0009-postgres-instead-of-object-storage.md), [persistence](../architecture/persistence.md), [data model](../reference/data-model.md)

## Context

The brief asks for persistence that stores snapshots and incremental updates (M4).
M4 also asks for snapshot compaction, version history, restore, and a 2,000-object board that loads in under two seconds.
The walkthrough asks how snapshots and updates are stored.
A write that the server acknowledges must survive a crash.

## Decision

- The sync service owns three tables:
  - `board_updates(board_id, seq, data, instance_id, created_at)`: one row per persisted batch.
  - `board_snapshots(board_id, upto_seq, state, object_count, updated_at)`: one compacted state per board. `state` is zstd-compressed Yjs v1 data.
  - `board_versions(id, board_id, name, kind, state, object_count, created_by, created_at)`: full copies with kind `auto`, `manual`, or `pre_restore`.
- WebSocket updates buffer for at most 100 ms or 256 KiB. The actor merges the buffer into one row.
- gRPC writes (`ApplyMutations`, `RevertChangeset`, `SaveVersion`, `RestoreVersion`) persist before they respond.
- Compaction runs after a flush when a board has more than 500 rows or more than 1 MiB of updates. It takes a Postgres advisory lock, upserts the snapshot (zstd level 3), and deletes the merged rows. If the lock is taken, it skips.
- Load reads the snapshot, then applies the updates with `seq > upto_seq` in order.
- The actor saves an auto version every 10 minutes of activity and keeps the latest 50.

## Consequences

- Load cost depends on the snapshot size plus at most 500 rows, not on the full edit history.
- Clients keep every edit until the server echoes it, and resend on reconnect. A crash loses at most the unacknowledged buffer, which clients resend.
- Applying a Yjs update twice is idempotent. The catch-up poll and compaction can overlap safely.
- Version rows grow with board size. The auto version limit bounds that growth.
- Postgres holds binary Yjs data. SQL cannot query object fields. The API reads objects through BoardSync instead.

## Alternatives rejected

- **Rewrite the full document on every change.** Write cost grows with board size, and concurrent writers race on one row.
- **Keep only the update log.** Load time grows without bound and breaks the two-second target.
- **An object table as the source of truth.** Canvas edits and API edits would need two write paths. The brief requires one CRDT for both.
- **Restore by replaying the log to a point in time.** Compaction deletes old rows, so the log cannot serve as history. Versions are explicit copies instead.
