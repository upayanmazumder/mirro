# Persistence

This page explains how Mirro stores boards and relational data.
Contributors read it before they change storage, versions, or the outbox.
Issue #38 (I37) completes this page.

## Scope

This page covers these topics:

- Yjs snapshots plus updates in Postgres.
- Compaction and version history.
- The transactional outbox.
- The durability guarantee of each write path.

## Transactions

The API runs multi-statement writes with `postgres.InTx`.
The callback receives a `pgx.Tx` and creates its feature's sqlc queries with `db.New(tx)`.
The helper uses read committed isolation and retries SQLSTATE `40001` or `40P01` up to three times.
Keep external side effects outside the callback.
Write events to the outbox in the same transaction.

## Related

- [Data model](../reference/data-model.md)
- [Realtime sync](realtime-sync.md)
