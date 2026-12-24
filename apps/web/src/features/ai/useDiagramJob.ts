import {
  useMutationState,
  useQuery,
  type QueryClient,
} from "@tanstack/react-query";
import type { AiJob } from "../../api/gen";
import {
  getAiJobOptions,
  listAiJobsOptions,
} from "../../api/gen/@tanstack/react-query.gen";
import { AI_JOB_CREATE } from "../../api/mutations";
import { isActive, newer, POLL_MS, STATUS_LABELS } from "./jobs";

/** The list that the AI panel shows. The board reads the same query, so both see one request. */
export function recentJobsOptions(boardId: string) {
  return listAiJobsOptions({
    path: { board_id: boardId },
    query: { sort: "-created_at", limit: 20 },
  });
}

/** True when the variables of a create request ask for a diagram. Voice requests send a Blob instead. */
function isDiagramRequest(variables: unknown): boolean {
  if (typeof variables !== "object" || variables === null) return false;
  if (!("body" in variables)) return false;
  const { body } = variables;
  return (
    typeof body === "object" &&
    body !== null &&
    "kind" in body &&
    body.kind === "diagram"
  );
}

/** The latest cached state of one job, from the list and the job poll. It is missing when neither is cached. */
export function cachedJob(
  queryClient: QueryClient,
  boardId: string,
  jobId: string,
): AiJob | undefined {
  const listed = queryClient
    .getQueryData(recentJobsOptions(boardId).queryKey)
    ?.items.find((item) => item.id === jobId);
  const polled = queryClient.getQueryData(
    getAiJobOptions({ path: { job_id: jobId } }).queryKey,
  );
  return listed === undefined ? polled : newer(listed, polled);
}

export interface DiagramJob {
  /** True from the press until the job reaches a final state. */
  busy: boolean;
  /** The running job. It is missing while the request is still on its way. */
  job: AiJob | undefined;
  /** The short status for people: the job stage, or its status label. */
  stage: string;
}

/** Follows this user's diagram request from the press to its final state, in the panel and on the board. */
export function useDiagramJob(boardId: string, userId: string): DiagramJob {
  const sending = useMutationState({
    filters: { mutationKey: AI_JOB_CREATE, status: "pending" },
    select: (mutation) => isDiagramRequest(mutation.state.variables),
  }).some(Boolean);
  const { data: list } = useQuery(recentJobsOptions(boardId));
  const listed = list?.items.find(
    (item) =>
      item.kind === "diagram" &&
      item.requested_by === userId &&
      isActive(item.status),
  );
  const { data: polled } = useQuery({
    ...getAiJobOptions({ path: { job_id: listed?.id ?? "" } }),
    enabled: listed !== undefined,
    refetchInterval: (query) =>
      isActive(query.state.data?.status ?? listed?.status) ? POLL_MS : false,
  });
  const job = listed === undefined ? undefined : newer(listed, polled);
  const running = job !== undefined && isActive(job.status);
  return {
    busy: sending || running,
    job: running ? job : undefined,
    stage:
      job === undefined || !running
        ? "Starting"
        : job.stage.length > 0
          ? job.stage
          : STATUS_LABELS[job.status],
  };
}
