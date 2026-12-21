# ADR 0004: Let any sync instance serve any board, with Valkey fan-out

A client can connect to any sync instance for any board.
Instances share updates and awareness through Valkey pub/sub, and a Postgres catch-up poll repairs any missed message.
This removes sticky routing and satisfies the two-instance bonus (B3).

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0002](0002-yjs-with-rust-sync-server.md), [ADR 0003](0003-snapshots-plus-updates.md), [scaling](../architecture/scaling.md)

## Context

Mirro runs at least two sync instances in production and in local Compose.
Bonus B3 asks for realtime collaboration across two server instances with Redis pub/sub.
The load balancer path is Cloudflare, then Traefik, then a Kubernetes Service. It has no board-aware routing.
When an instance dies, its clients must reconnect elsewhere and lose no acknowledged edit.

## Decision

- Each instance has a 16-byte instance UUID and a `MIRRO_INSTANCE_ID` name.
- When an actor loads a board, it first subscribes to `mirro:board:{id}:doc`, `mirro:board:{id}:awareness`, and `mirro:board:{id}:events`. It buffers messages during the load and applies them after.
- The actor publishes each local update and awareness change with its instance UUID as a prefix. It ignores messages that carry its own prefix.
- An instance applies remote updates with origin `remote` and broadcasts them to its local clients. It does not persist them. The origin instance persists its own updates.
- Pub/sub is only the fast path. Every 2 seconds, and right after a Valkey reconnect, each actor reads `board_updates` rows from other instances with `seq > last_seen`.
- If Valkey is down, the instance logs the error, counts it in a metric, and keeps serving local clients. Readiness checks only Postgres.

## Consequences

- Any instance can take any client. Scale-out and pod loss need no routing change.
- A missed pub/sub message delays delivery by at most 2 seconds. It never loses the update.
- Every instance that serves a board holds a full copy of that document in memory.
- Two instances can both persist rows for one board. Yjs merges them because updates commute.
- Valkey becomes a latency dependency, not a durability dependency.

## Alternatives rejected

- **Sticky routing by board id.** The edge path has no consistent hashing by board. Rebalancing on scale events would drop connections.
- **One sync instance.** It is a single point of failure and does not satisfy B3.
- **Valkey streams for document updates.** Postgres already holds the durable log. A second durable log adds trimming and recovery work with no gain.
- **Only pub/sub, with no catch-up poll.** Pub/sub drops messages during reconnects. Clients would drift until their next full sync.
