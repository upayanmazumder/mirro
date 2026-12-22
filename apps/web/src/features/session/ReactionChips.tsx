import { useSyncExternalStore } from "react";
import type * as Y from "yjs";
import type { BoardObject } from "@mirro/board-model";
import { useObjectReactions } from "./hooks";
import { CHIP_OFFSET, MIN_CHIP_ZOOM, chipsWidth } from "./chips-layout";
import { REACTIONS, toggleReaction } from "./reactions";

/** The part of the canvas scene that the chips read. */
interface SceneView {
  subscribe: (listener: () => void) => () => void;
  snapshot: () => readonly BoardObject[];
}

interface ReactionChipsProps {
  doc: Y.Doc;
  scene: SceneView;
  userId: string;
  canReact: boolean;
  camera: { x: number; y: number; zoom: number };
}

const EMOJI = new Map<string, { emoji: string; name: string }>(
  REACTIONS.map(({ id, emoji, name }) => [id, { emoji, name }]),
);

/**
 * The reactions of each sticky as chips under it. They are DOM, so they stay sharp and can be pressed.
 * A canvas point (px, py) shows at ((px - x) * zoom, (py - y) * zoom), like the other layers.
 */
export function ReactionChips({
  doc,
  scene,
  userId,
  canReact,
  camera,
}: ReactionChipsProps) {
  const reactions = useObjectReactions(doc, userId);
  const objects = useSyncExternalStore(scene.subscribe, scene.snapshot);
  if (camera.zoom < MIN_CHIP_ZOOM || reactions.size === 0) return null;
  return (
    <>
      {objects.map((object) => {
        const counts = reactions.get(object.id);
        if (object.type !== "sticky" || counts === undefined) return null;
        return (
          <div
            key={object.id}
            role="group"
            aria-label={`Reactions on ${object.text.trim() || "a note"}`}
            className="pointer-events-auto absolute flex flex-wrap gap-1"
            style={{
              left: (object.x - camera.x) * camera.zoom,
              top: (object.y + object.h - camera.y) * camera.zoom + CHIP_OFFSET,
              maxWidth: chipsWidth(object.w * camera.zoom),
            }}
          >
            {counts.map(({ reaction, count, mine }) => {
              const known = EMOJI.get(reaction);
              return (
                <button
                  key={reaction}
                  type="button"
                  disabled={!canReact}
                  aria-pressed={mine}
                  aria-label={`${known?.name ?? reaction}, ${count}`}
                  onClick={() =>
                    toggleReaction(doc, userId, object.id, reaction)
                  }
                  className={`border-line text-ink focus-visible:outline-accent flex h-6 min-w-12 items-center justify-center gap-1 rounded-full border px-1.5 text-xs font-bold outline-offset-1 focus-visible:outline-2 ${mine ? "bg-accent-soft border-accent" : "bg-surface"} ${canReact ? "hover:bg-paper" : ""}`}
                >
                  <span aria-hidden>{known?.emoji}</span>
                  <span aria-hidden className="tabular-nums">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
    </>
  );
}
