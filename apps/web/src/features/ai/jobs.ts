import type { AiJob, AiJobKind, AiJobStatus } from "../../api/gen";

/** How often an open job card asks for news while the job runs. */
export const POLL_MS = 1000;

export const KIND_LABELS: Record<AiJobKind, string> = {
  cluster: "Cluster notes",
  diagram: "Diagram",
  summary: "Board summary",
  critique: "Design critique",
  voice: "Voice notes",
};

export const STATUS_LABELS: Record<AiJobStatus, string> = {
  queued: "Waiting",
  running: "Working",
  succeeded: "Done",
  failed: "Failed",
  canceled: "Canceled",
  reverted: "Undone for everyone",
};

export function isActive(status: AiJobStatus | undefined): boolean {
  return status === "queued" || status === "running";
}

/** The text after "Undo for everyone". Skipped changes are edits that someone made after Mo. */
export function revertMessage(reverted: number, skipped: number): string {
  const done = `Undid ${reverted} ${reverted === 1 ? "change" : "changes"}.`;
  if (skipped === 0) return done;
  return `${done} ${skipped} ${skipped === 1 ? "change stays" : "changes stay"}, because someone edited ${skipped === 1 ? "it" : "them"} after Mo changed ${skipped === 1 ? "it" : "them"}.`;
}

/** The newer of two reads of one job. A finished job never goes back to an open status. */
export function newer(list: AiJob, polled: AiJob | undefined): AiJob {
  if (polled === undefined) return list;
  return isActive(list.status) ? polled : list;
}
