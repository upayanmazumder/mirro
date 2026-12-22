import { MousePointer2 } from "lucide-react";
import { toScreen, type OverlayCamera } from "./camera";
import type { Peer } from "./state";

export function RemoteCursors({
  peers,
  camera,
}: {
  peers: Peer[];
  camera: OverlayCamera;
}) {
  return peers.map((peer) => {
    if (!peer.cursor) return null;
    const point = toScreen(camera, peer.cursor);
    return (
      <div
        key={peer.clientId}
        data-testid="remote-cursor"
        className="absolute top-0 left-0 flex items-start motion-safe:transition-transform motion-safe:duration-75"
        style={{ transform: `translate(${point.x}px, ${point.y}px)` }}
      >
        <MousePointer2
          aria-hidden
          size={18}
          fill={peer.user.color}
          color={peer.user.color}
        />
        <span
          className="shadow-paper mt-4 -ml-1 rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap text-white"
          style={{ backgroundColor: peer.user.color }}
        >
          {peer.user.name}
        </span>
      </div>
    );
  });
}
