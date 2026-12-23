# Events

This page lists the realtime events and the Valkey keys that carry them.
Contributors read it before they add an event or a channel.

## Event payloads

Every event is a JSON object with a `type` discriminator.
The OpenAPI schema `RealtimeEvent` in `api/public/components/schemas` defines them as a `oneOf`.
Go and TypeScript use the generated types. Sync forwards event bytes without parsing them.

| Type                   | Fields                                        | Published to                    |
| ---------------------- | --------------------------------------------- | ------------------------------- |
| `ai_job.updated`       | `job_id`, `board_id`, `status`                | Board events                    |
| `comment.created`      | `board_id`, `thread_id`, `comment_id`         | Board events                    |
| `comment.updated`      | `board_id`, `thread_id`, `comment_id`         | Board events                    |
| `comment.deleted`      | `board_id`, `thread_id`, `comment_id`         | Board events                    |
| `thread.updated`       | `board_id`, `thread_id`                       | Board events                    |
| `version.created`      | `board_id`, `version_id`                      | Board events                    |
| `board.restored`       | `board_id`, `version_id`                      | Board events                    |
| `membership.changed`   | `board_id`, `user_id`, `caps` (array or null) | Board events                    |
| `session.revoked`      | `sid`                                         | Session channel                 |
| `board.deleted`        | `board_id`                                    | Board events                    |
| `notification.created` | `notification` object                         | User notifications channel      |
| `error`                | `code` from the error catalog                 | Sent by sync on its own sockets |

The `error` event uses the same wrapper and is sent only by sync for protocol and permission failures.
Client event frames are not accepted.

## Valkey keys

| Key                             | Kind    | Payload                                                                       |
| ------------------------------- | ------- | ----------------------------------------------------------------------------- |
| `mirro:board:{id}:doc`          | Pub/sub | 16-byte instance UUID followed by the binary Yjs update                       |
| `mirro:board:{id}:awareness`    | Pub/sub | 16-byte instance UUID followed by the binary awareness update                 |
| `mirro:board:{id}:events`       | Pub/sub | JSON event from the `RealtimeEvent` schema                                    |
| `mirro:user:{id}:notifications` | Pub/sub | JSON `notification.created` event                                             |
| `mirro:sessions`                | Pub/sub | JSON `session.revoked` event. No subscriber reads this channel on `main` yet. |
| `mirro:ai-jobs`                 | Stream  | Field `job_id`                                                                |
| `mirro:voice-jobs`              | Stream  | Field `job_id`                                                                |
| `mirro:ai-jobs:dead`            | Stream  | Dead-letter entry after three deliveries                                      |
| `mirro:rl:{scope}:{key}`        | Counter | Fixed-window rate limit with `INCR` and `PEXPIRE`                             |

The worker reads both job streams through consumer group `mirro-workers`.
Streams trim to about 10,000 entries with `MAXLEN ~ 10000`.
The sync instance prefix is a UUID v5 of `MIRRO_INSTANCE_ID`, so a restarted instance still drops its own echoes.

## Outbox publishing

Only the API publishes JSON events, and it writes them to the `outbox` table inside the transaction that changes state.
Only the outbox relay contacts Valkey.
Writes that need a stream entry, such as AI job creation, add an `xadd` row in the same transaction.
Each new notification also adds a `webpush` row when the person has a device subscription.
The relay:

1. Listens for `pg_notify('mirro_outbox', '')` and also wakes every second.
2. Claims up to 100 pending rows with `FOR UPDATE SKIP LOCKED`.
3. Calls `PUBLISH` or `XADD` with a five-second timeout.
4. Sets `published_at` on success. On failure it increments `attempts`, records `last_error`, and retries with backoff from 100 ms up to 5 s.

A second loop sends `webpush` rows apart from the events, so a slow push service never delays them.
It claims up to four rows, sends them at the same time to every device of each person, and allows 30 seconds for each row.
A 404 or 410 deletes the subscription. A `webpush` row stops after five failed attempts.

Every API replica can run the relay safely because of `SKIP LOCKED`.
Consumers must tolerate duplicates. Events trigger UI refetches, and the worker treats a 409 on `start` as an acknowledgement.

Sync publishes only binary document and awareness frames, and sends error frames on its own sockets.
It subscribes to board event channels and forwards JSON payloads as tag 100 frames.
The notifications socket subscribes to `mirro:user:{id}:notifications` and forwards each payload as a tag 100 frame.
On a subscription error, sync reconnects with exponential backoff from 500 ms to 15 s and runs durable catch-up.

## Sync handling of membership and session events

The API publishes `membership.changed` and `session.revoked` as events.
Sync forwards them to connected sockets as tag 100 payloads.
Sync does not change the stored capabilities on an open connection, and it does not close a socket on `session.revoked`.
The connection keeps the capabilities from its ticket until it reconnects.
A reconnect needs a fresh ticket, so a removed member or a revoked session cannot open a new socket.

## Related

- [Realtime protocol](realtime-protocol.md)
- [Realtime sync architecture](../architecture/realtime-sync.md)
- [Persistence](../architecture/persistence.md)
- [Error catalog](errors.md)
