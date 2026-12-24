import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { AiJob } from "../../api/gen";
import {
  getAiJobOptions,
  listAiJobsQueryKey,
} from "../../api/gen/@tanstack/react-query.gen";
import { isActive, newer, POLL_MS } from "./jobs";
import { recentJobsOptions } from "./useDiagramJob";

/**
 * Applies this user's AI jobs once, when one that this browser saw run succeeds.
 * The board page mounts it, so a result lands with the AI panel open or closed.
 * A job that was already final the first time it showed never applies.
 */
export function useFinishedJobs(
  boardId: string,
  userId: string,
  onApplied: (job: AiJob) => void,
) {
  const queryClient = useQueryClient();
  const { data: list } = useQuery(recentJobsOptions(boardId));
  const mine = (list?.items ?? []).filter(
    (item) => item.requested_by === userId,
  );
  const running = mine.filter((item) => isActive(item.status));
  // The same keys and intervals as the job cards, so a card and this hook share one request per job.
  const polled = useQueries({
    queries: running.map((listed) => ({
      ...getAiJobOptions({ path: { job_id: listed.id } }),
      refetchInterval: (query: {
        state: { data: AiJob | undefined };
      }): number | false =>
        isActive(query.state.data?.status ?? listed.status) ? POLL_MS : false,
    })),
    combine: (results) => results.map((result) => result.data),
  });
  // Maps a job id to false while it runs and to true once it settled.
  const seen = useRef(new Map<string, boolean>());

  // No dependency list: the guard map makes each settle run once, and the callback is always the latest.
  useEffect(() => {
    const reads = new Map(
      running.map((item, index) => [item.id, polled[index]] as const),
    );
    for (const item of mine) {
      const job = newer(item, reads.get(item.id));
      const state = seen.current.get(job.id);
      if (isActive(job.status)) {
        if (state === undefined) seen.current.set(job.id, false);
        continue;
      }
      if (state !== false) continue;
      seen.current.set(job.id, true);
      void queryClient.invalidateQueries({
        queryKey: listAiJobsQueryKey({ path: { board_id: boardId } }),
      });
      if (job.status === "succeeded") onApplied(job);
    }
  });
}
