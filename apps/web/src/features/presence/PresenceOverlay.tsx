import { useEffect, useRef } from "react";
import type { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";
import { toWorld, type OverlayCamera } from "./camera";
import { useLocalPresence, usePeers } from "./hooks";
import { RemoteCursors } from "./RemoteCursors";
import { RemoteSelections } from "./RemoteSelections";

type Props = {
  awareness: Awareness;
  doc: Y.Doc;
  user: { id: string; name: string };
  camera: OverlayCamera;
  /** The ids that this user has selected on the canvas. */
  selection: readonly string[];
};

/**
 * Shows remote cursors and selection outlines, and publishes this user's cursor and selection.
 * Mount it in the canvas layer, so it covers the canvas.
 */
export function PresenceOverlay({
  awareness,
  doc,
  user,
  camera,
  selection,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const presence = useLocalPresence(awareness, user);
  const peers = usePeers(awareness);

  useEffect(() => presence.setSelection(selection), [presence, selection]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let inside = false;
    // The overlay lets pointer events through to the canvas, so it reads moves from the window.
    const onMove = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      const within = x >= 0 && y >= 0 && x <= box.width && y <= box.height;
      if (within) presence.setCursor(toWorld(camera, { x, y }));
      else if (inside) presence.setCursor(null);
      inside = within;
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [presence, camera]);

  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <RemoteSelections doc={doc} peers={peers} camera={camera} />
      <RemoteCursors peers={peers} camera={camera} />
    </div>
  );
}
