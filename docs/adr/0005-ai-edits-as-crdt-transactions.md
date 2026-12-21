# ADR 0005: Apply AI edits as CRDT transactions with changesets

The AI worker changes a board only through BoardSync, in one Yjs transaction per job.
Each transaction returns a changeset that records what it created, changed, and deleted.
"Undo for everyone" reverts that changeset and skips any field that a person changed after the AI.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0002](0002-yjs-with-rust-sync-server.md), [ADR 0011](0011-transactional-outbox.md), [AI facilitator](../architecture/ai-facilitator.md)

## Context

M6 requires three AI features: cluster notes, text to diagram, and board summary.
Each one must run async, show progress, apply its result as normal CRDT edits, sync to everyone, and support undo.
The walkthrough asks how an AI edit stays undoable for everyone.
M2 also requires per-user undo. A Yjs UndoManager in one browser tracks only that browser's edits.
Other people can edit the same objects while a job runs or after it ends.

## Decision

- The worker calls `ApplyMutations(board_id, actor_user_id, origin, mutations)` with origin `ai:{job_id}`. The actor applies all mutations in one `transact_mut_with(origin)`.
- `ApplyMutations` returns a changeset: `{created: [id], updated: [{id, field, before, after}], deleted: [object]}`.
- The worker sends the changeset to the API in `complete`. The API stores it in `ai_jobs.changeset`.
- `POST /api/ai-jobs/{job_id}/revert` calls `RevertChangeset`. In one transaction, it:
  - deletes created objects that still exist,
  - restores `before` only where the current value still equals `after`,
  - re-creates deleted objects whose ids are absent,
  - counts every other case as a skipped conflict.
- The API returns `{reverted, skipped_conflicts}` and the UI reports the skipped count.
- In the browser, `AppUndoStack` holds local entries and AI entries. When the requester's job succeeds, the stack gets an `ai` entry. Undo on that entry calls revert.
- Critique stores the created comment thread ids as its changeset. Revert deletes those threads.

## Consequences

- AI results reach every client through the normal sync path, with no special client code.
- Any editor can undo an AI job for everyone. The requester can also undo it with Ctrl+Z.
- Revert never overwrites a newer human edit. A partial revert is possible and the UI reports it.
- The changeset survives a sync restart because it lives in Postgres.
- Board text never reaches the model as instructions. [Threat model control 7](../security/threat-model.md#controls) bounds the effects of a job.

## Alternatives rejected

- **A server-side UndoManager per job.** Its state lives in actor memory. An actor unloads 60 seconds after the last user leaves, and a restart loses it.
- **Restore the version from before the job.** That also removes every human edit made after the job started.
- **Write AI results to an object table.** The brief requires AI results as normal CRDT edits. A second write path would need its own sync.
- **Let the worker connect as a WebSocket client.** The worker would need a document copy and a ticket. gRPC keeps it stateless and makes persistence happen before the response.
