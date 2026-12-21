# Realtime sync

This page explains how Mirro keeps a board in sync across browsers.
Contributors read it before they change the board document or the sync service.
Issue #38 (I37) completes this page.

## Scope

This page covers these topics:

- The Yjs board document and its object fields.
- Conflict semantics for concurrent edits.
- The board actor that serializes changes for each board.
- Per-user undo.

## Related

- [Realtime protocol](../reference/realtime-protocol.md)
- [Persistence](persistence.md)
- [Scaling](scaling.md)
