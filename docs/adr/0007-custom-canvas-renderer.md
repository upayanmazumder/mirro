# ADR 0007: Build a custom Canvas 2D renderer

Mirro draws the board with its own Canvas 2D renderer.
It culls objects outside the viewport, caches a bitmap per object, and redraws only when something changes.
A DOM overlay handles text editing, cursors, and selection handles.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0002](0002-yjs-with-rust-sync-server.md), [architecture overview](../architecture/overview.md)

## Context

M2 needs infinite pan and zoom, shapes, sticky notes, text, connectors, frames, select, move, resize, and per-user undo.
M4 needs a 2,000-object board to load in under two seconds. G2 asks for smooth panning at that size.
The canvas must read and write the Yjs document directly, so remote edits appear without a translation layer.
The board needs keyboard access and a screen-reader path.

## Decision

- Render with Canvas 2D in `apps/web/src/features/canvas`.
- Keep an rbush spatial index in sync with Y events. Draw only objects that intersect the viewport, in `z` order.
- Cache one bitmap per object, keyed by id, text hash, size, and a zoom bucket (0.25, 0.5, 1, 2, 4). Evict with an LRU at 64 MiB.
- Redraw on `requestAnimationFrame` only when an object or the camera is dirty.
- Draw handles and previews on a second overlay canvas.
- Edit text in a textarea overlay. Write changes to Y.Text through fast-diff.
- Expose an accessible object list (a React Aria GridList) beside the canvas for keyboard and screen-reader users.

## Consequences

- Draw cost depends on visible objects, not total objects.
- Text in a bitmap is not selectable or readable by assistive technology. The object list and the live region cover this.
- Mirro owns hit testing, snapping, connectors, and frames. Unit tests cover the geometry in `packages/board-model`.
- Exports (PNG, SVG, PDF) reuse the renderer and the geometry code.

## Alternatives rejected

- **tldraw.** Its license sets conditions on production use. The project prefers OSS parts with no production conditions.
- **SVG or DOM nodes per object.** Thousands of nodes make pan and zoom expensive in layout and paint.
- **WebGL.** Text rendering, hit testing, and the bitmap cache all get harder. Canvas 2D meets the targets with less code.
