# Scaling

This page explains how Mirro scales out and survives instance loss.
Contributors and operators read it before they change replicas or fan-out.

## Any-instance sync

Any sync replica can serve any board.
The registry uses a DashMap with an async OnceCell per board id, so concurrent requests for a cold board share one load.
A loaded actor holds the board document, awareness state, local connections, a command queue of 1,024 messages, and the persistence buffer.
An actor with no local connections flushes and unloads after 60 seconds.

Local document and awareness updates go two ways:

- Postgres is the durable path. The origin actor appends the update before it echoes it to clients.
- Valkey pub/sub is the latency path. The origin actor publishes the encoded update with a 16-byte instance prefix.

Other sync instances subscribe to `mirro:board:{id}:doc`, `:awareness`, and `:events` before they load a board.
They ignore messages that carry their own instance prefix.
Remote document updates apply with origin `remote` and broadcast to local sockets. The remote instance does not append the update again.
If a publish fails, sync logs the failure and increments `mirro_sync_redis_publish_errors_total`.
Local sockets keep working while Valkey is down because readiness checks only Postgres.

## Catch-up and recovery

Pub/sub can lose a message during a reconnect or an instance restart.
Each loaded actor also reads `board_updates` rows after its last seen sequence every two seconds.
Right after a Valkey reconnect, the actor runs catch-up immediately.
If a newer snapshot exists past the actor watermark, the actor applies the snapshot first, then the remaining rows.
Yjs makes duplicate update delivery safe.
The sequence append takes a per-board transaction advisory lock so a later row cannot commit before an earlier row for the same board.
A remote instance advances its watermark only after it reads all rows through the sequence.

When a client disconnects, it keeps unacknowledged edits locally and requests missing state on reconnect with a fresh ticket.
A second sync instance can load the board from the snapshot and update log and continue the session.
WebSocket shutdown flushes actors, sends close code 1012, and waits at most 20 seconds.

## Replicas and autoscaling

Production values in `deploy/helm/mirro/values-prod.yaml` set:

| Service   | Replicas | Autoscaling                                             | Disruption budget |
| --------- | -------- | ------------------------------------------------------- | ----------------- |
| api       | 2        | HPA 2 to 4 on 70% CPU                                   | `minAvailable: 1` |
| sync      | 2        | HPA 2 to 4 on 70% CPU                                   | `minAvailable: 1` |
| ai-worker | 1        | KEDA ScaledObject 1 to 2 on `mirro:ai-jobs` lag above 5 | none              |
| postgres  | 1        | none                                                    | none              |
| valkey    | 1        | none                                                    | none              |

The api and sync Deployments roll with `maxSurge: 1` and `maxUnavailable: 0`.
The worker Deployment uses `Recreate` because it holds a single in-memory Whisper model and model files in an emptyDir.
Local values disable HPA, PDB, and KEDA and run one api, two sync instances, and one worker.
Two sync instances remain in local values so the fan-out path is exercised during development.

The migration runs as an init container in every api pod.
Goose takes a Postgres session lock, so one pod migrates while the other waits.
The seed Job runs after install and upgrade when `MIRRO_SEED_DEMO` is true.

## Bottlenecks and limits

- One board actor serializes all changes for that board. This makes each board single-threaded by design and keeps Yjs transitions ordered.
- A board holds at most 20,000 objects. More returns 409 `board_full`.
- AI jobs are limited to 10 per board and 30 per user per 10 minutes, with at most 10 unfinished jobs per user. A job creates at most 40 objects.
- Sync WebSocket frames are limited to 2 MiB, 200 messages per second, and a 75-second pong timeout.
- API JSON bodies are limited to 1 MiB. Voice uploads are limited to 2.5 MiB.
- Postgres uses a pool of 10 connections and `statement_timeout=5000`.

## Measured results

The load generator `tools/loadgen`, the browser performance spec, and the S1 to S3 scenarios arrive in issue #33.
The [benchmarks page](../operations/benchmarks.md) records the measured results and hardware when they exist.
Targets from the requirements are a 2,000-object board load under two seconds and a 95th percentile pan frame time under 20 ms.

## Related

- [Benchmarks](../operations/benchmarks.md)
- [Capacity](../operations/capacity.md)
- [Realtime sync](realtime-sync.md)
- [Persistence](persistence.md)
- [ADR 0004](../adr/0004-any-instance-sync-with-valkey-fan-out.md)
