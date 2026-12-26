# Roles

This page defines the four board roles and their capabilities.
Evaluators and contributors read it to check access rules.

The source of truth is `catalog/capabilities.yaml`.
`make gen` writes Go and TypeScript constants from it.
The API returns the caller's role and capability names on workspace and board responses, and the web app enables controls from that list only.

## Capability matrix

| Capability        | owner | editor | commenter | viewer | Used for                                                                                            |
| ----------------- | ----- | ------ | --------- | ------ | --------------------------------------------------------------------------------------------------- |
| `board.read`      | yes   | yes    | yes       | yes    | Read board and objects, list members, read comments, hold a board WebSocket, show a presence cursor |
| `presence.write`  | yes   | yes    | yes       | yes    | Send awareness updates on a board socket                                                            |
| `board.edit`      | yes   | yes    | no        | no     | Edit the document through WebSocket frames or object routes                                         |
| `comment.write`   | yes   | yes    | yes       | no     | Create, update, and delete comments, create and resolve threads                                     |
| `ai.run`          | yes   | yes    | no        | no     | Create and cancel AI jobs                                                                           |
| `ai.revert`       | yes   | yes    | no        | no     | Revert an AI job                                                                                    |
| `version.save`    | yes   | yes    | no        | no     | Save a named version                                                                                |
| `version.restore` | yes   | yes    | no        | no     | Restore a version                                                                                   |
| `share.manage`    | yes   | no     | no        | no     | List, create, and revoke share links                                                                |
| `member.manage`   | yes   | no     | no        | no     | Add, change, and delete board members                                                               |
| `board.rename`    | yes   | no     | no        | no     | Rename a workspace or board                                                                         |
| `board.delete`    | yes   | no     | no        | no     | Delete a board or workspace                                                                         |

Owners manage sharing and members. Editors edit the board and run AI jobs. Commenters write comments but cannot edit objects. Viewers read the board and show a cursor.

## Effective role

The server resolves a board role in this order:

1. Use the row in `board_members` for the user and board when it exists.
2. Otherwise use the row in `workspace_members` for the user and the board's workspace.
3. Otherwise return 404 `board_not_found`.

A missing membership returns 404, so the server does not reveal whether a board exists.
A member whose role lacks the capability gets 403 `forbidden`.

The query also excludes soft-deleted boards.
Workspace routes use the same order with workspace membership only and return 404 `workspace_not_found` for non-members.

## Member rules

- The last workspace owner cannot be deleted or downgraded. The server returns 409 `last_owner`.
- A workspace owner is an owner on every board in the workspace. A board role below owner for a workspace owner returns 403 `forbidden`.
- When a member becomes a workspace owner, the server deletes their board roles in that workspace.
- A share link carries a role. Accepting it inserts or updates `board_members` and never lowers an existing higher role.
- A revoked or expired share link returns 410 `link_expired`.
- Member lists show emails only to workspace owners and editors. Other callers get `email: null`, and their member search matches names only. Adding a workspace member by email still tells the owner whether the email is registered.
- Membership changes publish `membership.changed` with the new capability list or null after removal.
- Board deletion publishes `board.deleted`.
- Every board handler calls `authz.Authorize`. The role-matrix test covers every route family.

## Realtime enforcement

The API puts capability names in the 60-second board ticket.
Sync checks for `board.read` on connect and checks `board.edit` on each frame.
A connection without `board.edit` gets a dropped update and an `error` frame with `code=read_only`.
After 20 dropped frames, sync closes the socket with 4403.
Sync deletes the connection's awareness states when the socket leaves.

A ticket carries no role name and sync keeps no role matrix.
A membership change affects a socket when the client reconnects with a fresh ticket.

## Related

- [Security architecture](../architecture/security.md)
- [Threat model](../security/threat-model.md)
- [HTTP API](http-api.md)
- [Realtime protocol](realtime-protocol.md)
