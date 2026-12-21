import { objectsMap, readObject } from "@mirro/board-model";
import type * as Y from "yjs";
import { toScreen, type OverlayCamera } from "./camera";
import { useDocVersion } from "./hooks";
import type { Peer } from "./state";

type Outline = {
  key: string;
  color: string;
  left: number;
  top: number;
  width: number;
  height: number;
  rotation: number;
};

function outlines(doc: Y.Doc, peers: Peer[], camera: OverlayCamera): Outline[] {
  const objects = objectsMap(doc);
  return peers.flatMap((peer) =>
    peer.selection.flatMap((id) => {
      const map = objects.get(id);
      const object = map ? readObject(map) : null;
      if (!object) return [];
      const corner = toScreen(camera, { x: object.x, y: object.y });
      return [
        {
          key: `${peer.clientId}:${id}`,
          color: peer.user.color,
          left: corner.x,
          top: corner.y,
          width: object.w * camera.zoom,
          height: object.h * camera.zoom,
          rotation: object.rotation,
        },
      ];
    }),
  );
}

export function RemoteSelections({
  doc,
  peers,
  camera,
}: {
  doc: Y.Doc;
  peers: Peer[];
  camera: OverlayCamera;
}) {
  // The outlines read the mutable Y.Doc, so the compiler must not reuse an earlier result.
  "use no memo";
  useDocVersion(doc);
  return outlines(doc, peers, camera).map((outline) => (
    <div
      key={outline.key}
      data-testid="remote-selection"
      className="absolute top-0 left-0 border-2"
      style={{
        borderColor: outline.color,
        width: outline.width,
        height: outline.height,
        transform: `translate(${outline.left}px, ${outline.top}px) rotate(${outline.rotation}deg)`,
        transformOrigin: "center",
      }}
    />
  ));
}
