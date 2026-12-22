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

/** The ids of the objects that a job created. A critique creates none. */
export function createdObjectIds(changeset: unknown): string[] {
  const parsed = parseChangeset(changeset);
  return parsed !== null && "created" in parsed ? parsed.created : [];
}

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
  const newNotes = created.filter(isNote).length;
  const messages: Record<AiJob["kind"], string> = {
    cluster: `Mo grouped your notes: ${count(changed.filter(isNote).length, "note", "notes")} changed`,
    diagram: "Mo drew a diagram",
    summary:
      newNotes === 0
        ? "Mo wrote a summary"
        : `Mo wrote a summary, with ${count(newNotes, "action note", "action notes")}`,
    critique: "Mo left comments",
    voice: `Mo added ${count(newNotes, "note", "notes")} from your recording`,
  };
  return { jobId: job.id, ids, message: messages[job.kind] };
}
