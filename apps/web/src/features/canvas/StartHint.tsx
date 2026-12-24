import { useEffect, useState, useSyncExternalStore } from "react";
import { useTouchFirst } from "../../lib/keys";
import { Button } from "../../ui/Button";
import { Mo } from "../../ui/brand/Mo";
import type { Scene } from "./scene";

const START_HINT_KEY = "mirro.hint.start";

/** The hint teaches the first steps, so it leaves once the user has made this many objects. */
const LEARNED_AFTER = 3;

function isDone(): boolean {
  try {
    return localStorage.getItem(START_HINT_KEY) === "done";
  } catch {
    return true;
  }
}

function markDone(): void {
  try {
    localStorage.setItem(START_HINT_KEY, "done");
  } catch {
    // Without storage the hint shows again on the next empty board, which is harmless.
  }
}

interface StartHintProps {
  scene: Scene;
  userId: string;
  canEdit: boolean;
  /**
   * True once the doc holds the server copy. Before that a full board can look empty,
   * so the hint decides only after it.
   */
  synced: boolean;
}

/** Shows the first steps on an empty board, once per browser, to people who can edit. */
export function StartHint({ scene, userId, canEdit, synced }: StartHintProps) {
  const objects = useSyncExternalStore(scene.subscribe, scene.snapshot);
  const touchFirst = useTouchFirst();
  const [done, setDone] = useState(isDone);
  // The board size counts only when it first syncs. Later notes are the user's own practice.
  const [eligible, setEligible] = useState<boolean | null>(null);
  if (synced && eligible === null) setEligible(objects.length <= 1);
  const made = objects.filter((object) => object.createdBy === userId).length;
  const learned = made >= LEARNED_AFTER;
  const shown = canEdit && !done && eligible === true;
  useEffect(() => {
    if (shown && learned) markDone();
  }, [shown, learned]);
  if (!shown || learned) return null;

  return (
    <section
      aria-labelledby="start-hint-title"
      className="rounded-card border-line bg-surface text-ink shadow-float motion-rise absolute z-10 flex gap-3 border p-4 max-md:inset-x-3 max-md:top-16 md:start-3 md:top-3 md:w-80"
    >
      <div className="shrink-0 pt-1">
        <Mo pose="idle" size={48} />
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <h2 id="start-hint-title" className="text-xl">
          Your board is ready
        </h2>
        <ul className="text-muted flex flex-col gap-1 text-sm">
          {touchFirst ? (
            <>
              <li>Tap the sticky note tool, then tap the board.</li>
              <li>Drag with two fingers to move around.</li>
              <li>Pinch to zoom.</li>
              <li>Press and hold for more actions.</li>
            </>
          ) : (
            <>
              <li>Press S and click to add a note.</li>
              <li>Hold Space and drag to move around.</li>
              <li>Press ? for all shortcuts.</li>
            </>
          )}
        </ul>
        <Button
          size="sm"
          className="self-start"
          onPress={() => {
            markDone();
            setDone(true);
          }}
        >
          Got it
        </Button>
      </div>
    </section>
  );
}
