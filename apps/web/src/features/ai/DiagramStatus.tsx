import { Label, ProgressBar } from "react-aria-components";
import { Mo } from "../../ui/brand/Mo";
import { useDiagramJob } from "./useDiagramJob";

/**
 * Sits in the top stack of the canvas while Mo draws a diagram. The result bar replaces it when the job ends.
 * This is the one live region for the request. The panel card shows the same stage as plain text.
 */
export function DiagramStatus({
  boardId,
  userId,
}: {
  boardId: string;
  userId: string;
}) {
  const { busy, job, stage } = useDiagramJob(boardId, userId);
  if (!busy) return null;
  const known = job !== undefined && job.progress > 0;
  return (
    <section
      aria-label="Mo's diagram"
      className="rounded-card border-line bg-surface text-ink shadow-float motion-rise pointer-events-auto flex w-full max-w-full items-center gap-3 border py-2 ps-2 pe-4 @lg:w-max"
    >
      <Mo pose="think" size={44} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p role="status" className="font-bold">
          Mo is drawing a diagram.
        </p>
        <ProgressBar
          isIndeterminate={!known}
          value={known ? job.progress : undefined}
          className="flex flex-col gap-1"
        >
          {({ percentage }) => (
            <>
              <div className="flex justify-between gap-3 text-sm">
                <Label className="sr-only">Diagram progress</Label>
                <span aria-hidden className="text-muted">
                  {stage}
                </span>
              </div>
              <div className="bg-line h-2 min-w-40 overflow-hidden rounded-full">
                <div
                  className={`bg-accent h-2 rounded-full motion-reduce:animate-none motion-reduce:transition-none ${known ? "transition-[width]" : "w-1/3 animate-pulse"}`}
                  style={known ? { width: `${percentage ?? 0}%` } : undefined}
                />
              </div>
            </>
          )}
        </ProgressBar>
      </div>
    </section>
  );
}
