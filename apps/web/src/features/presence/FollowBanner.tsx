import { useEffect, useRef } from "react";
import type { Awareness } from "y-protocols/awareness";
import { Button } from "../../ui/Button";
import { usePeers } from "./hooks";
import type { PresenceView } from "./state";

type Props = {
  awareness: Awareness;
  /** The awareness client id that this user follows, or null. */
  following: number | null;
  /** Gets the followed person's view each time it changes. */
  onView: (view: PresenceView) => void;
  /** Ends following, from the button or when the person leaves the board. */
  onStop: () => void;
};

/**
 * While this user follows someone, it passes that person's view on, frames the canvas in their color,
 * and shows who it follows with a way to stop. Mount it in the canvas layer.
 */
export function FollowBanner({ awareness, following, onView, onStop }: Props) {
  const peers = usePeers(awareness);
  const leader =
    following === null
      ? undefined
      : peers.find((peer) => peer.clientId === following);
  const view = leader?.view;
  // Peers change on every cursor move, so the view passes on only when its numbers change.
  const applied = useRef<string | null>(null);

  useEffect(() => {
    if (following !== null && leader === undefined) onStop();
  }, [following, leader, onStop]);

  useEffect(() => {
    if (!view) {
      applied.current = null;
      return;
    }
    const key = `${view.x},${view.y},${view.zoom},${view.w},${view.h}`;
    if (key === applied.current) return;
    applied.current = key;
    onView(view);
  }, [view, onView]);

  if (leader === undefined) return null;
  return (
    <>
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ boxShadow: `inset 0 0 0 2px ${leader.user.color}` }}
      />
      <div className="border-line bg-surface text-ink shadow-float motion-rise pointer-events-auto absolute top-3 left-1/2 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border py-1 ps-3 pe-1 @max-3xl:top-16 @3xl:max-w-[calc(100%-16rem)]">
        <span
          aria-hidden
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: leader.user.color }}
        />
        <p role="status" className="min-w-0 truncate text-sm font-bold">
          Following {leader.user.name}
        </p>
        <Button size="sm" className="rounded-full" onPress={onStop}>
          Stop following
        </Button>
      </div>
    </>
  );
}
