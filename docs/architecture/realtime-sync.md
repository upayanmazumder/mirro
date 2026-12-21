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

## Board document

`packages/board-model` owns the object model of the board document.
The web app edits objects only through its functions.
The sync service must apply the same rules when it changes objects.

- `doc.getMap("objects")` holds one Y.Map for each object, keyed by a ULID.
- Each object has `id`, `type`, `x`, `y`, `w`, `h`, `rotation`, `text` (Y.Text), `z`, `parent`, `style` (Y.Map), `createdBy`, `createdAt`, and `updatedAt`.
- `rotation` is in degrees, clockwise on screen, around the object center.
- `z` is a fractional-index key. A new object goes on top of the z order.
- A connector also has `from` and `to`. An attached endpoint follows the anchor of its object. A free endpoint uses its stored `x` and `y`.
- A connector box is the box of its path. A move of a shape updates the box of each attached connector in the same transaction.
- A delete of an object clears `parent` on its children. It also turns each attached connector end into a free end at the same point.
- Numbers stay inside the limits of the `BoardObject` schema in `api/public`. Text keeps at most 10,000 characters. A board holds at most 20,000 objects.
- Local edits use the origin `LOCAL_ORIGIN`. A patch that changes nothing writes nothing, so it adds no undo step.

`testdata/fractional-index.json` holds the shared key vectors.
The TypeScript package and the Rust port both pass them.
Run `pnpm --filter @mirro/board-model vectors` to generate the file again.

## Related

- [Realtime protocol](../reference/realtime-protocol.md)
- [Persistence](persistence.md)
- [Scaling](scaling.md)
