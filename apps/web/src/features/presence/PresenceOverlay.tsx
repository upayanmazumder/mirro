import { useEffect, useRef } from "react";
import type { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";
import type { OverlayCamera } from "./camera";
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
 * Mount it as the last child of the canvas element, so it covers the canvas and reads pointer moves on it.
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
    const surface = ref.current?.parentElement;
    if (!surface) return;
    const onMove = (event: PointerEvent) => {
      const box = surface.getBoundingClientRect();
      presence.setCursor(
        camera.toWorld({
          x: event.clientX - box.left,
          y: event.clientY - box.top,
        }),
      );
    };
    const onLeave = () => presence.setCursor(null);
    surface.addEventListener("pointermove", onMove);
    surface.addEventListener("pointerleave", onLeave);
    return () => {
      surface.removeEventListener("pointermove", onMove);
      surface.removeEventListener("pointerleave", onLeave);
    };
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
