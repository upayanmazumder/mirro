import { bounds } from "@mirro/board-model";
import { Lock } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toCanvas, type Camera } from "./camera";
import { HIT_PIXELS } from "./gesture";
import type { CanvasSession } from "./session";

interface LockHintProps {
  session: Pick<CanvasSession, "scene" | "store" | "host">;
  camera: Camera;
}

/** Shows a lock at the corner of a locked object while the pointer rests on it, so a drag that does nothing makes sense. */
export function LockHint({ session, camera }: LockHintProps) {
  const { host, scene, store } = session;
  const [hovered, setHovered] = useState<string | null>(null);
  const all = useSyncExternalStore(scene.subscribe, scene.snapshot);
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const onMove = (event: PointerEvent) => {
      if (!(event.target instanceof HTMLCanvasElement)) return;
      const box = element.getBoundingClientRect();
      const { camera: now } = store.getState();
      const hit = scene.hitAt(
        toCanvas(now, {
          x: event.clientX - box.left,
          y: event.clientY - box.top,
        }),
        HIT_PIXELS / now.zoom,
      );
      setHovered(hit?.locked === true ? hit.id : null);
    };
    const onLeave = () => setHovered(null);
    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerleave", onLeave);
    return () => {
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerleave", onLeave);
    };
  }, [host, scene, store]);
  const object = all.find((item) => item.id === hovered);
  if (object === undefined || !object.locked) return null;
  const box = bounds(object);
  return (
    <span
      aria-hidden
      className="bg-surface text-ink shadow-paper border-line pointer-events-none absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border"
      style={{
        left: (box.x + box.w - camera.x) * camera.zoom,
        top: (box.y - camera.y) * camera.zoom,
      }}
    >
      <Lock size={14} />
    </span>
  );
}
