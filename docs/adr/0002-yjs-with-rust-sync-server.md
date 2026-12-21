# ADR 0002: Use Yjs with a Rust sync server

Mirro stores each board as one Yjs document.
A Rust server built on yrs runs one actor per loaded board and speaks the y-protocols messages over WebSocket.
Browsers use the JavaScript Yjs library, so both sides share one binary update format.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0003](0003-snapshots-plus-updates.md), [ADR 0004](0004-any-instance-sync-with-valkey-fan-out.md), [realtime sync](../architecture/realtime-sync.md), [realtime protocol](../reference/realtime-protocol.md)

## Context

The brief requires a CRDT. It names Yjs and Automerge as examples.
Canvas edits and evaluator object mutations must use the same CRDT.
Mirro needs 10 or more concurrent editors per board, live cursors, offline edits, and merge on reconnect (M3).
The server must enforce roles on every write. Client checks alone do not satisfy M1.

## Decision

- Model each board as one Yjs document:
  - `objects` is a Y.Map keyed by ULID. Each value is a Y.Map of fields.
  - Text is Y.Text, so concurrent typing merges per character.
  - `z` is a fractional-index string, so reorders do not conflict.
- The web app uses Yjs 13.6, y-protocols, and y-indexeddb.
- The sync server uses Rust with tokio, axum, and yrs 0.28. It encodes and decodes messages with `yrs::sync`.
- One `BoardActor` owns each loaded document. It serializes every change for that board through one command channel.
- The server checks the ticket capabilities on each frame. It drops sync and update frames from read-only roles.
- The API never writes the document directly. It calls the BoardSync gRPC service, which applies mutations inside the actor.
- Mirro adds one custom message tag (100) for JSON events. Tags 0 and 1 stay standard sync and awareness.

## Consequences

- Every replica converges without a central lock. Field writes are last-writer-wins by Lamport clock, then client id.
- A delete beats a concurrent field update. Users can lose a concurrent edit on a deleted object. This is the expected CRDT behavior.
- Offline edits merge on reconnect through sync step 1 and step 2.
- One actor per board makes ordering simple. A very hot board is limited to one CPU core on one instance.
- The Rust server must stay compatible with the Yjs version in the browser. Integration tests cover both sides.

## Alternatives rejected

- **Automerge.** Yjs has a mature awareness protocol, IndexedDB persistence, and text bindings that the canvas needs. yrs gives the server the same update format.
- **The y-websocket server and client.** The client cannot change its URL per connection. Mirro needs a fresh short-lived ticket on every connect. The Node server also lacks per-frame role checks.
- **The `y-sync` crate.** Its last release is from 2023. `yrs::sync` now provides the same messages.
- **Server-authoritative operations without a CRDT.** Offline edits would need custom merge rules. The brief asks for a CRDT.
