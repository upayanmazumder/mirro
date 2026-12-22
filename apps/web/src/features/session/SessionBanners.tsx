import { useEffect, useState } from "react";
import type * as Y from "yjs";
import { Button } from "../../ui/Button";
import { Mo } from "../../ui/brand/Mo";
import { useTimer, useVoting } from "./hooks";
import { clock, countdown, stopTimer, type TimerState } from "./timer";
import { clearVoting, endVoting } from "./votes";

interface SessionBannersProps {
  doc: Y.Doc;
  userId: string;
  canEdit: boolean;
  /** True while another banner sits at the top, such as following someone or a result from Mo, so these move below it. */
  lowered?: boolean;
}

const pill =
  "border-line bg-surface text-ink shadow-float motion-rise pointer-events-auto flex max-w-full items-center gap-2 rounded-full border py-1 ps-3 pe-1";

/** The current time, refreshed four times a second while a timer shows. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [running]);
  return now;
}

function VotingBanner({
  doc,
  userId,
  canEdit,
}: Omit<SessionBannersProps, "lowered">) {
  const { voting, left } = useVoting(doc, userId);
  if (voting === null) return null;
  if (voting.revealed)
    return (
      <div className={pill}>
        <p role="status" className="text-sm font-bold">
          Voting ended. The totals are on the notes.
        </p>
        {canEdit ? (
          <Button
            size="sm"
            className="rounded-full"
            onPress={() => clearVoting(doc)}
          >
            Clear votes
          </Button>
        ) : null}
      </div>
    );
  return (
    <div className={pill}>
      <p role="status" className="text-sm font-bold">
        {canEdit
          ? `Voting: ${left} of ${voting.perPerson} votes left`
          : "Voting is on. Only editors can vote."}
      </p>
      {canEdit ? (
        <Button
          size="sm"
          className="rounded-full"
          onPress={() => endVoting(doc)}
        >
          End voting
        </Button>
      ) : null}
    </div>
  );
}

function TimerPill({
  doc,
  timer,
  canEdit,
}: {
  doc: Y.Doc;
  timer: TimerState;
  canEdit: boolean;
}) {
  const now = useNow(true);
  const state = countdown(timer, now);
  if (state.phase === "none") return null;
  if (state.phase === "done")
    return (
      <div className={pill}>
        <Mo pose="cheer" size={40} />
        <p role="status" className="pe-2 text-sm font-bold">
          {"Time's up"}
        </p>
      </div>
    );
  return (
    <div className={pill}>
      <span aria-hidden className="bg-accent size-2 shrink-0 rounded-full" />
      <p
        role="timer"
        aria-label="Time left"
        className="text-sm font-bold tabular-nums"
      >
        {clock(state.remainingMs)}
      </p>
      {canEdit ? (
        <Button
          size="sm"
          className="rounded-full"
          onPress={() => stopTimer(doc)}
        >
          Stop timer
        </Button>
      ) : null}
    </div>
  );
}

/** The vote banner and the timer pill, at the top center of the canvas. Everyone sees them. */
export function SessionBanners({
  doc,
  userId,
  canEdit,
  lowered = false,
}: SessionBannersProps) {
  const timer = useTimer(doc);
  return (
    <div
      className={`pointer-events-none absolute left-1/2 z-10 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-col items-center gap-2 @max-3xl:max-w-[calc(100%-1.5rem)] ${lowered ? "top-16 @max-3xl:top-28" : "top-3 @max-3xl:top-16"}`}
    >
      <VotingBanner doc={doc} userId={userId} canEdit={canEdit} />
      {timer === null ? null : (
        <TimerPill doc={doc} timer={timer} canEdit={canEdit} />
      )}
    </div>
  );
}
