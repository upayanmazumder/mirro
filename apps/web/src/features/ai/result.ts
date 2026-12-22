import { parseChangeset } from "@mirro/board-model";
import type { AiJob } from "../../api/gen";

/** What the result bar shows after a job that this user asked for. */
export interface AiResult {
  jobId: string;
  message: string;
  /** The objects that the job added or changed. The canvas outlines them. */
  ids: string[];
}

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * Says what Mo did in plain words. Only sticky notes count as notes,
 * so frames that a cluster adds do not inflate "notes changed".
 */
export function aiResult(
  job: Pick<AiJob, "id" | "kind" | "changeset">,
  isNote: (id: string) => boolean,
): AiResult {
  const changeset = parseChangeset(job.changeset);
  if (changeset !== null && "comment_thread_ids" in changeset)
    return {
      jobId: job.id,
      ids: [],
      message: `Mo left ${count(changeset.comment_thread_ids.length, "comment", "comments")}`,
    };
  const created = changeset?.created ?? [];
  const createdIds = new Set(created);
  const changed = [
    ...new Set(changeset?.updated.map((change) => change.id) ?? []),
  ].filter((id) => !createdIds.has(id));
  const ids = [...created, ...changed];
  const newNotes = count(
    created.filter(isNote).length,
    "new note",
    "new notes",
  );
  const messages: Record<AiJob["kind"], string> = {
    cluster: `Mo grouped your notes: ${count(changed.filter(isNote).length, "note", "notes")} changed`,
    diagram: "Mo drew a diagram",
    summary: `Mo wrote a summary: ${newNotes}`,
    critique: "Mo left comments",
    voice: `Mo added notes from your recording: ${newNotes}`,
  };
  return { jobId: job.id, ids, message: messages[job.kind] };
}
