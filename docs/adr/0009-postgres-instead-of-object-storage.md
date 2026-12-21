# ADR 0009: Store binary data in Postgres, not object storage

Mirro keeps board snapshots, versions, and voice uploads in Postgres `bytea` columns.
It runs no object store.
If a future feature needs object storage, Mirro uses SeaweedFS.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0003](0003-snapshots-plus-updates.md), [persistence](../architecture/persistence.md), [capacity](../operations/capacity.md)

## Context

Mirro stores three kinds of binary data:

- Board snapshots and update batches, as zstd-compressed Yjs data.
- Board versions, as full Yjs state copies.
- Voice notes for B1, up to 2 MiB each. The API deletes each one when its job ends.

The production node has limited memory, and other apps share it.
Each extra service needs memory, backups, and upgrades.

## Decision

- Store snapshots, updates, and versions in sync-owned Postgres tables.
- Store voice uploads in `ai_job_blobs(job_id, content_type, data)`, with a check that `data` is 2 MiB or less. The row cascades on job delete.
- The worker fetches audio through the internal API, not from storage.
- Run one Postgres 18 per app, as the cluster does for other apps. Back it up with the existing backup targets.
- If Mirro ever needs object storage, use SeaweedFS. Do not use MinIO.

## Consequences

- One datastore holds all durable state. One backup covers it.
- A version restore and a snapshot load are plain row reads in one transaction.
- Large blobs make Postgres rows bigger and backups slower. The 2 MiB limit, zstd, and blob deletion keep this small.
- No presigned URLs exist. Every binary read goes through a service that checks auth.

## Alternatives rejected

- **SeaweedFS now.** It adds a stateful service with no current need.
- **MinIO.** The project rules exclude it.
- **A hosted object store.** It adds an external account, credentials, and egress for data under a few MiB.
- **The node filesystem.** It breaks with more than one replica and has no transactions with the job row.
