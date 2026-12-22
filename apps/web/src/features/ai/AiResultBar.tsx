import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toUserMessage } from "../../api/errors";
import { listAiJobsQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { mutations } from "../../api/mutations";
import { Mo } from "../../ui/brand/Mo";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import { showToast } from "../../ui/Toasts";
import { revertMessage } from "./jobs";
import type { AiResult } from "./result";

interface AiResultBarProps {
  boardId: string;
  result: AiResult;
  canRevert: boolean;
  /** Set when some of the changed objects are out of view. It moves the view to them. */
  onShow?: () => void;
  onDismiss: () => void;
}

/** Sits over the top of the canvas after Mo changes the board, so the user can keep or undo it there. */
export function AiResultBar({
  boardId,
  result,
  canRevert,
  onShow,
  onDismiss,
}: AiResultBarProps) {
  const queryClient = useQueryClient();
  const revert = useMutation({
    ...mutations.revertAiJob(),
    onSuccess: (data) => {
      showToast({
        title: revertMessage(data.reverted, data.skipped_conflicts),
        tone: "success",
      });
      onDismiss();
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: listAiJobsQueryKey({ path: { board_id: boardId } }),
      }),
  });

  return (
    <section
      aria-label="Mo's changes"
      className="rounded-card border-line bg-surface text-ink shadow-float motion-rise pointer-events-auto absolute top-3 left-1/2 z-10 flex w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center gap-x-3 gap-y-2 border py-2 ps-2 pe-3 @lg:w-max"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 @max-lg:basis-full">
        <Mo pose="cheer" size={44} />
        <p role="status" className="min-w-0 flex-1 font-bold">
          {result.message}
        </p>
      </div>
      <div className="flex gap-2 @max-lg:ps-1">
        {onShow === undefined ? null : (
          <Button size="sm" onPress={onShow}>
            Show
          </Button>
        )}
        <Button size="sm" onPress={onDismiss}>
          Keep
        </Button>
        {canRevert ? (
          <Button
            size="sm"
            variant="danger"
            isPending={revert.isPending}
            onPress={() => revert.mutate({ path: { job_id: result.jobId } })}
          >
            Undo for everyone
          </Button>
        ) : null}
      </div>
      {revert.error ? (
        <FormError message={toUserMessage(revert.error)} />
      ) : null}
    </section>
  );
}
