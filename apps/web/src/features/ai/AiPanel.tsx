import type { Point } from "@mirro/board-model";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Group,
  MessageSquareWarning,
  Mic,
  ScrollText,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { lazy, Suspense, useId, useState, type ReactNode } from "react";
import { Button as AriaButton } from "react-aria-components";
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
import { AI_JOB_CREATE, mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { SkeletonRows } from "../../ui/Skeleton";
import { JobCard } from "./JobCard";

// The recorder loads only when the AI tab shows.
const VoiceRecorder = lazy(() =>
  import("./VoiceRecorder").then((module) => ({
    default: module.VoiceRecorder,
  })),
);

/** The worker clusters at least this many notes. */
const MIN_CLUSTER = 3;

const ROW = "rounded-card border-line bg-surface flex gap-3 border p-3";

function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="rounded-control bg-accent-soft text-accent grid size-9 shrink-0 place-items-center">
      <Icon aria-hidden size={18} />
    </span>
  );
}

/** One action that starts with a single press. The whole row is the button. */
function ActionRow({
  icon,
  title,
  help,
  isDisabled,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  help: ReactNode;
  isDisabled: boolean;
  onPress: () => void;
}) {
  const helpId = useId();
  return (
    <li>
      <AriaButton
        aria-label={title}
        aria-describedby={helpId}
        isDisabled={isDisabled}
        onPress={onPress}
        className={`${ROW} hovered:bg-paper pressed:scale-[.99] w-full text-start transition-[transform,background-color] duration-(--dur-fast) disabled:opacity-60`}
      >
        <RowIcon icon={icon} />
        <span className="flex flex-col gap-0.5">
          <span className="font-bold">{title}</span>
          <span id={helpId} className="text-muted text-sm">
            {help}
          </span>
        </span>
      </AriaButton>
    </li>
  );
}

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
  // The list is empty before the first request shows up, so "Nothing yet" waits until no request is on its way.
  const asking = useIsMutating({ mutationKey: AI_JOB_CREATE }) > 0;
  const listing = jobs.isPending || jobs.isFetching;

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="ai-actions" className="flex flex-col gap-3">
        <h2 id="ai-actions" className="font-heading text-2xl">
          Ask Mo
        </h2>
        {canRun ? null : (
          <p className="text-muted text-sm">Only editors can ask Mo.</p>
        )}
        <ul className="flex flex-col gap-2">
          <ActionRow
            icon={Group}
            title="Cluster selected notes"
            help={
              clusterReady
                ? `${selection.length} objects are selected.`
                : `Select ${MIN_CLUSTER} or more notes first.`
            }
            isDisabled={!canRun || !clusterReady}
            onPress={() => run({ kind: "cluster", object_ids: [...selection] })}
          />
          <li className={ROW}>
            <RowIcon icon={Workflow} />
            <div className="min-w-0 flex-1">
              <Form
                label="Draw a diagram"
                errors={fieldErrors}
                onSubmit={(values) =>
                  run({
                    kind: "diagram",
                    prompt: values.prompt ?? "",
                    ...origin(),
                  })
                }
              >
                <TextField
                  label="Diagram prompt"
                  name="prompt"
                  description="Describe the steps or parts to draw."
                  isDisabled={!canRun}
                  isRequired
                />
                <Button
                  type="submit"
                  size="sm"
                  className="self-start"
                  isDisabled={!canRun}
                >
                  Draw a diagram
                </Button>
              </Form>
            </div>
          </li>
          <ActionRow
            icon={ScrollText}
            title="Summarize board"
            help="Writes the main points as a note."
            isDisabled={!canRun}
            onPress={() => run({ kind: "summary", scope: "board" })}
          />
          <ActionRow
            icon={MessageSquareWarning}
            title="Critique design"
            help="Leaves comments on weak spots."
            isDisabled={!canRun}
            onPress={() => run({ kind: "critique", scope: "board" })}
          />
          <li className={ROW}>
            <RowIcon icon={Mic} />
            <div className="min-w-0 flex-1">
              <Suspense fallback={null}>
                <VoiceRecorder
                  boardId={boardId}
                  isDisabled={!canRun}
                  origin={origin}
                />
              </Suspense>
            </div>
          </li>
        </ul>
        <FormError
          message={
            create.error && Object.keys(create.error.fieldErrors).length === 0
              ? toUserMessage(create.error)
              : null
          }
        />
      </section>
      <section aria-labelledby="ai-jobs" className="flex flex-col gap-2">
        <h2 id="ai-jobs" className="font-heading text-xl">
          Recent requests
        </h2>
        {jobs.isError ? (
          <FormError message={toUserMessage(jobs.error)} />
        ) : (jobs.data?.items.length ?? 0) === 0 && (asking || listing) ? (
          <SkeletonRows
            label="Loading your requests."
            count={1}
            rowClassName="rounded-card h-20"
          />
        ) : jobs.data?.items.length === 0 ? (
          <EmptyState pose="sleep" title="Nothing yet. Ask Mo to start." />
        ) : (
          <ul aria-labelledby="ai-jobs" className="flex flex-col gap-2">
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
