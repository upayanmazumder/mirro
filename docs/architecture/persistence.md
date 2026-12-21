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

## Related

- [Data model](../reference/data-model.md)
- [Realtime sync](realtime-sync.md)
