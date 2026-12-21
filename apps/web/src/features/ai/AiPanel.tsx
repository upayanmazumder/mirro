import type { Point } from "@mirro/board-model";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import {
  issueFieldErrors,
  toUserMessage,
  type FieldErrors,
} from "../../api/errors";
import type { AiJob, AiJobInput } from "../../api/gen";
import {
  listAiJobsOptions,
  listAiJobsQueryKey,
} from "../../api/gen/@tanstack/react-query.gen";
import { zCreateAiJobBody } from "../../api/gen/zod.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { JobCard } from "./JobCard";

// The recorder loads only when the AI tab shows.
const VoiceRecorder = lazy(() =>
  import("./VoiceRecorder").then((module) => ({
    default: module.VoiceRecorder,
  })),
);

/** The worker clusters at least this many notes. */
const MIN_CLUSTER = 3;

interface AiPanelProps {
  boardId: string;
  userId: string;
  canRun: boolean;
  canRevert: boolean;
  /** The ids of the selected objects on the canvas. */
  selection: readonly string[];
  /** Where a new diagram goes: the middle of the visible part of the board. */
  origin: () => Point;
  /** Runs once when a job that this user started succeeds. */
  onApplied: (job: AiJob) => void;
}

export function AiPanel({
  boardId,
  userId,
  canRun,
  canRevert,
  selection,
  origin,
  onApplied,
}: AiPanelProps) {
  const queryClient = useQueryClient();
  const path = { board_id: boardId };
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const jobs = useQuery(
    listAiJobsOptions({ path, query: { sort: "-created_at", limit: 20 } }),
  );
  const create = useMutation({
    ...mutations.createAiJob(),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: listAiJobsQueryKey({ path }) }),
    onError: (error) => setFieldErrors(error.fieldErrors),
  });

  function run(input: AiJobInput) {
    const parsed = zCreateAiJobBody.safeParse(input);
    if (!parsed.success) {
      setFieldErrors(issueFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    create.mutate({ path, body: parsed.data });
  }

  const clusterReady = selection.length >= MIN_CLUSTER;

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="ai-actions" className="flex flex-col gap-2">
        <h2 id="ai-actions" className="font-bold">
          Ask the AI facilitator
        </h2>
        {canRun ? null : (
          <p className="text-sm">
            You can see AI jobs. Editors can start them.
          </p>
        )}
        <Button
          isDisabled={!canRun || !clusterReady}
          aria-describedby="ai-cluster-help"
          onPress={() => run({ kind: "cluster", object_ids: [...selection] })}
        >
          Cluster selected notes
        </Button>
        <p id="ai-cluster-help" className="text-sm">
          {clusterReady
            ? `${selection.length} objects are selected.`
            : `Select ${MIN_CLUSTER} or more notes first.`}
        </p>
        <Form
          label="Draw a diagram"
          errors={fieldErrors}
          onSubmit={(values) =>
            run({ kind: "diagram", prompt: values.prompt ?? "", ...origin() })
          }
        >
          <TextField
            label="Diagram prompt"
            name="prompt"
            description="Describe the steps or parts to draw."
            isDisabled={!canRun}
            isRequired
          />
          <Button type="submit" isDisabled={!canRun}>
            Draw a diagram
          </Button>
        </Form>
        <Button
          isDisabled={!canRun}
          onPress={() => run({ kind: "summary", scope: "board" })}
        >
          Summarize board
        </Button>
        <Button
          isDisabled={!canRun}
          onPress={() => run({ kind: "critique", scope: "board" })}
        >
          Critique design
        </Button>
        <p className="text-sm">
          The critique adds its findings as comment threads.
        </p>
        <Suspense fallback={null}>
          <VoiceRecorder
            boardId={boardId}
            isDisabled={!canRun}
            origin={origin}
          />
        </Suspense>
        <FormError
          message={
            create.error && Object.keys(create.error.fieldErrors).length === 0
              ? toUserMessage(create.error)
              : null
          }
        />
      </section>
      <section aria-labelledby="ai-jobs" className="flex flex-col gap-2">
        <h2 id="ai-jobs" className="font-bold">
          AI jobs
        </h2>
        {jobs.isError ? (
          <FormError message={toUserMessage(jobs.error)} />
        ) : jobs.data?.items.length === 0 ? (
          <p className="text-sm">No AI jobs on this board yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {jobs.data?.items.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                userId={userId}
                canRevert={canRevert}
                onApplied={onApplied}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
