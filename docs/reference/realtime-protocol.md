# Realtime protocol

Browsers connect to sync over binary WebSocket frames.
Each board connection needs a short-lived API ticket and an allowed origin.
Read this contract before changing a client or the sync service.

## Connection and tickets

Connect to `/v1/boards/{board_id}?ticket=<jwt>` on the sync host for a board socket.
Connect to `/v1/notifications?ticket=<jwt>` for the user notification socket.
The API signs tickets with HS256 and `MIRRO_REALTIME_TICKET_SECRET`.
Claims are `sub`, `sid`, `bid`, `caps`, `name`, `color`, `scope`, `exp`, and `jti`.
A board ticket has `scope=board`, the requested `bid`, and `board.read` in `caps`.
A notifications ticket has `scope=notifications`, no `bid`, and an empty `caps` list.
The API issues it for 60 seconds. Expiry is checked at connection time, not during the session.
A reconnect needs a fresh ticket.

Sync checks `Origin` before the upgrade.
It must match `MIRRO_ALLOWED_ORIGINS` or the anchored `MIRRO_ALLOWED_ORIGIN_PATTERN`.
A missing or disallowed origin receives HTTP 403.
An invalid ticket closes the upgraded socket with 4401.
A missing or deleted board closes it with 4404.
Ticket claims and query strings are not logged.

## Binary messages

Frames contain one or more lib0 messages, in order.
Document updates use the Yjs v1 encoding.
The server uses `yrs::sync::Awareness`, `DefaultProtocol`, `Protocol`, and
`protocol::{Message, MessageReader, SyncMessage}` from yrs 0.28.2.

| Tag | Payload                                                                              |
| --- | ------------------------------------------------------------------------------------ |
| 0   | Sync message: step 1 carries a state vector, step 2 and update carry a Yjs v1 update |
| 1   | Awareness update                                                                     |
| 3   | Awareness query                                                                      |
| 100 | Mirro event, encoded as a lib0 varString containing JSON                             |

The server starts with sync step 1 and current awareness.
A client sends its state vector, receives step 2, and sends its missing state.
Updates from a local client use transaction origin `ws:{connection_id}`.
The server echoes document updates only after Postgres commits them.
Clients retain edits until this echo, and resend missing state after reconnect.
The client must also send a final update on unload.

Tag 100 decodes as `Message::Custom(100, payload)`.
The byte-length prefix of lib0 varString matches the custom message buffer prefix.
Event payloads follow the generated OpenAPI `RealtimeEvent` schema in [Events](events.md).
Board sockets receive events from `mirro:board:{id}:events` and errors that sync sends itself.
The notifications socket receives `notification.created` events from `mirro:user:{id}:notifications` as tag 100 frames.
A notifications socket rejects client data messages with `validation_error` and closes.
The error code and close reason come from the [error catalog](errors.md).
Client event and auth messages are not accepted.

## Permissions and awareness

Sync checks capabilities, not role names.
Without `board.edit`, step 2 and update messages are dropped.
Other valid messages in the frame still work.
Each dropped frame produces `error` with `code=read_only`.
The twentieth dropped frame closes the socket with 4403.

Sync applies an editor's update and then checks each object that it touched against the mutation limits.
An object with an unknown type, an unknown field, or a coordinate, text, style, order key or path outside the limits is removed in the same step.
An existing note whose merged text passes 10,000 characters is cut back to 10,000 instead.
Objects that the update added beyond the 20,000 limit are removed too.
The sender gets `validation_error` or `board_full`, and the twentieth such update closes the socket.
Other root maps are not checked.
Readers skip an object they cannot parse and log it.

Every awareness state must have `user.id` equal to ticket `sub` and `user.color` as `#RRGGBB`.
Sync replaces `user.name` with the ticket `name`.
A state is at most 64 KiB, and one connection owns at most 4 awareness client ids.
One connection cannot take a client id that another connection or another user holds.
Sync deletes a connection's awareness states when that connection leaves and tells other instances.
Sync drops a remote awareness state that its instance has not renewed for 60 seconds.
Malformed protocol or awareness data produces a validation error and closes the socket.

## Board document fields

The `objects` root map includes the `path` type for pen strokes.
Its `points` field is a shared array of 4–4000 finite numbers in x,y pairs.
The points are relative to the object's x,y position.
The optional `strokeWidth` style field accepts values from 1 to 24.

Objects have a `locked` boolean. Old objects without it are unlocked.
BoardSync rejects edits to a locked object's geometry, text, style or parent.
The same update can set `locked: false` to unlock and edit it.
Deleting a locked object also fails with `validation_error` for `locked`.

Editors can write the `session` and `reactions` root maps.
These maps persist and merge through the same update stream as objects.
Read-only clients cannot write any root map.

`GetVersionObjects` reads a saved version into a separate document.
It does not restore or change the live board.

## Limits and shutdown

- Maximum frame and reassembled message size: 2 MiB. Close code: 1009.
- Maximum rate: 200 WebSocket messages in a one-second window. Close code: 4429.
- Ping interval: 30 seconds. Close after 75 seconds without a pong.
- A frame may hold at most one `SyncStep1` and one awareness query. Close code: 1002.
- A connection may ask for full state (`SyncStep1` or an awareness query) 5 times in 10 seconds. Close code: 4429.
- Outgoing queues hold at most 256 messages and 8 MiB. A slow client disconnects and resynchronizes.
- A write that blocks for 10 seconds closes the connection.
- Maximum socket lifetime: 15 minutes. Close code: 4410. The client fetches a new ticket and reconnects.
- Shutdown flushes actors, closes sockets with 1012, and waits at most 20 seconds.

Each loaded board actor subscribes to its doc, awareness, and events channels before it loads the board.
It polls durable `board_updates` rows every two seconds and runs catch-up after a Valkey reconnect.
Membership and session events arrive as tag 100 frames.
A connection starts with the capabilities from its ticket.
A `membership.changed` event replaces them on that user's open connections, so a role change takes effect at once.
When the new capabilities lack `board.read`, or the member was removed, sync closes the socket with 4404.
A socket also ends after 15 minutes with close code 4410, and the web client then reconnects at once with a fresh ticket.
A reconnect needs a fresh ticket, so a member who left the board or a revoked session cannot open a new socket.

## Related

- [Events](events.md)
- [Realtime sync](../architecture/realtime-sync.md)
- [Persistence](../architecture/persistence.md)
