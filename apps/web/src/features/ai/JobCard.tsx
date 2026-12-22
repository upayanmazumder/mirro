import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Label, ProgressBar } from "react-aria-components";
import { errors } from "../../api/errors.gen";
import { toUserMessage } from "../../api/errors";
import type { AiJob } from "../../api/gen";
import {
  getAiJobOptions,
  getAiJobQueryKey,
  listAiJobsQueryKey,
} from "../../api/gen/@tanstack/react-query.gen";
import { mutations } from "../../api/mutations";
import { Mo, type MoPose } from "../../ui/brand/Mo";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import {
  isActive,
  KIND_LABELS,
  newer,
  POLL_MS,
  revertMessage,
  STATUS_LABELS,
} from "./jobs";

interface JobCardProps {
  job: AiJob;
  userId: string;
  canRevert: boolean;
  /** Runs once when a job that this user started succeeds while the card shows. */
  onApplied: (job: AiJob) => void;
}

export function JobCard({
  job: listed,
  userId,
  canRevert,
  onApplied,
}: JobCardProps) {
  const queryClient = useQueryClient();
  const path = { job_id: listed.id };
  const { data: polled } = useQuery({
    ...getAiJobOptions({ path }),
    enabled: isActive(listed.status),
    refetchInterval: (query) =>
      isActive(query.state.data?.status ?? listed.status) ? POLL_MS : false,
  });
  const job = newer(listed, polled);
  // Only a job that this card saw run counts as new, so old jobs never enter the undo stack.
  const [sawRun] = useState(() => isActive(listed.status));
  const settled = useRef(false);
  const listKey = listAiJobsQueryKey({ path: { board_id: listed.board_id } });
  const refresh = () => queryClient.invalidateQueries({ queryKey: listKey });

  useEffect(() => {
    if (!sawRun || isActive(job.status) || settled.current) return;
    settled.current = true;
    void queryClient.invalidateQueries({ queryKey: listKey });
    if (job.status === "succeeded" && job.requested_by === userId)
      onApplied(job);
  }, [job, listKey, onApplied, queryClient, sawRun, userId]);

  const cancel = useMutation({
    ...mutations.cancelAiJob(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: getAiJobQueryKey({ path }),
      });
      await refresh();
    },
  });
  const revert = useMutation({
    ...mutations.revertAiJob(),
    onSuccess: () => refresh(),
  });
  const label = KIND_LABELS[job.kind];
  const pose: MoPose | null = isActive(job.status)
    ? "think"
    : job.status === "succeeded"
      ? "land"
      : job.status === "failed"
        ? "oops"
        : null;

  return (
    <li className="rounded-card border-line bg-surface flex flex-col gap-2 border p-3">
      <div className="flex items-center gap-3">
        {pose === null ? null : <Mo pose={pose} size={40} />}
        <h3 className="flex-1 font-bold">{label}</h3>
        <span className="text-muted text-sm">{STATUS_LABELS[job.status]}</span>
      </div>
      {isActive(job.status) ? (
        <ProgressBar
          value={job.progress}
          valueLabel={job.stage}
          className="flex flex-col gap-1"
        >
          {({ percentage }) => (
            <>
              <div className="flex justify-between text-sm">
                <Label>{label} progress</Label>
                <span>{job.stage}</span>
              </div>
              <div className="bg-line h-2 rounded-full">
                <div
                  className="bg-accent h-2 rounded-full"
                  style={{ width: `${percentage ?? 0}%` }}
                />
              </div>
            </>
          )}
        </ProgressBar>
      ) : null}
      {job.status === "failed" && job.error !== null ? (
        <p className="text-danger text-sm">{errors[job.error].message}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {isActive(job.status) ? (
          <Button
            isPending={cancel.isPending}
            onPress={() => cancel.mutate({ path })}
          >
            Cancel
          </Button>
        ) : null}
        {job.status === "succeeded" && canRevert ? (
          <Button
            variant="danger"
            isPending={revert.isPending}
            onPress={() => revert.mutate({ path })}
          >
            Undo for everyone
          </Button>
        ) : null}
      </div>
      <FormError
        message={
          cancel.error
            ? toUserMessage(cancel.error)
            : revert.error
              ? toUserMessage(revert.error)
              : null
        }
      />
      {revert.data ? (
        <p role="status" className="text-sm">
          {revertMessage(revert.data.reverted, revert.data.skipped_conflicts)}
        </p>
      ) : null}
    </li>
  );
}
