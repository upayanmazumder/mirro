import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
} from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { DialogTrigger } from "react-aria-components";
import {
  issueFieldErrors,
  toUserMessage,
  type FieldErrors,
} from "../../api/errors";
import type { Version } from "../../api/gen";
import { zSaveVersionBody } from "../../api/gen/zod.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { SkeletonRows } from "../../ui/Skeleton";
import { showToast } from "../../ui/Toasts";
import { membersQuery, versionsQuery } from "./queries";
import { localRestores, RESTORE_WARNING, restoredByYou } from "./restore";

type HistoryPanelProps = {
  boardId: string;
  canSave: boolean;
  canRestore: boolean;
};

export function HistoryPanel(props: HistoryPanelProps) {
  return (
    <Suspense
      fallback={
        <SkeletonRows
          label="Loading the saved versions."
          count={3}
          rowClassName="rounded-card h-16"
        />
      }
    >
      <Versions {...props} />
    </Suspense>
  );
}

const kinds: Record<Version["kind"], string> = {
  manual: "Saved version",
  auto: "Automatic version",
  pre_restore: "Before a restore",
};

function Versions({ boardId, canSave, canRestore }: HistoryPanelProps) {
  const versions = useSuspenseInfiniteQuery(versionsQuery(boardId));
  // Names are a convenience. The list still shows when the member list fails.
  const members = useInfiniteQuery(membersQuery(boardId));
  const names = new Map(
    (members.data?.pages ?? [])
      .flatMap((page) => page.items)
      .map(({ user }) => [user.id, user.name]),
  );
  const items = versions.data.pages.flatMap((page) => page.items);
  const author = (version: Version) =>
    version.created_by === null
      ? "Mirro"
      : (names.get(version.created_by) ?? "A board member");

  return (
    <div className="flex flex-col gap-3">
      {canSave ? <SaveVersionDialog boardId={boardId} /> : null}
      {items.length === 0 ? (
        <p>This board has no saved versions.</p>
      ) : (
        <ul aria-label="Saved versions" className="flex flex-col gap-2">
          {items.map((version) => (
            <li
              key={version.id}
              className="rounded-control border-line flex flex-col gap-1 border p-2"
            >
              <span className="font-bold">
                {version.name ?? kinds[version.kind]}
              </span>
              <span className="text-sm">
                {kinds[version.kind]} · {author(version)} ·{" "}
                {objectCount(version.object_count)}
              </span>
              <time dateTime={version.created_at} className="text-sm">
                {new Date(version.created_at).toLocaleString()}
              </time>
              {canRestore ? (
                <RestoreDialog boardId={boardId} version={version} />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {versions.hasNextPage ? (
        <Button
          onPress={() => void versions.fetchNextPage()}
          isPending={versions.isFetchingNextPage}
        >
          Show more versions
        </Button>
      ) : null}
    </div>
  );
}

function objectCount(count: number) {
  return count === 1 ? "1 object" : `${count} objects`;
}

function useRefreshVersions(boardId: string) {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      queryKey: versionsQuery(boardId).queryKey,
    });
}

function SaveVersionDialog({ boardId }: { boardId: string }) {
  const refresh = useRefreshVersions(boardId);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const save = useMutation({
    ...mutations.saveVersion(),
    onError: (error) => setFieldErrors(error.fieldErrors),
    onSettled: refresh,
  });

  return (
    <DialogTrigger onOpenChange={() => save.reset()}>
      <Button variant="primary">Save version</Button>
      <Dialog title="Save a version">
        {({ close }) => (
          <Form
            label="Save a version"
            errors={fieldErrors}
            onSubmit={(values) => {
              const parsed = zSaveVersionBody.safeParse({ name: values.name });
              if (!parsed.success) {
                setFieldErrors(issueFieldErrors(parsed.error.issues));
                return;
              }
              setFieldErrors({});
              save.mutate(
                { path: { board_id: boardId }, body: parsed.data },
                { onSuccess: close },
              );
            }}
          >
            <TextField
              label="Version name"
              name="name"
              autoComplete="off"
              isRequired
            />
            <FormError
              message={
                save.error && Object.keys(save.error.fieldErrors).length === 0
                  ? toUserMessage(save.error)
                  : null
              }
            />
            <div className="flex justify-end gap-2">
              <Button onPress={close}>Cancel</Button>
              <Button
                type="submit"
                variant="primary"
                isPending={save.isPending}
              >
                Save
              </Button>
            </div>
          </Form>
        )}
      </Dialog>
    </DialogTrigger>
  );
}

function RestoreDialog({
  boardId,
  version,
}: {
  boardId: string;
  version: Version;
}) {
  const refresh = useRefreshVersions(boardId);
  const restore = useMutation({
    ...mutations.restoreVersion(),
    onMutate: () => {
      localRestores.add(version.id);
    },
    onSuccess: () => showToast(restoredByYou),
    onError: () => localRestores.take(version.id),
    // A failed restore can still have changed the board, so the list always refetches.
    onSettled: refresh,
  });
  const label = version.name ?? kinds[version.kind];

  return (
    <DialogTrigger onOpenChange={() => restore.reset()}>
      <Button className="self-start" aria-label={`Restore ${label}`}>
        Restore
      </Button>
      <Dialog title={`Restore ${label}?`}>
        {({ close }) => (
          <>
            <p>{RESTORE_WARNING}</p>
            <FormError
              message={restore.error ? toUserMessage(restore.error) : null}
            />
            <div className="flex justify-end gap-2">
              <Button onPress={close}>Cancel</Button>
              <Button
                variant="danger"
                isPending={restore.isPending}
                onPress={() =>
                  restore.mutate(
                    { path: { board_id: boardId, version_id: version.id } },
                    { onSuccess: close },
                  )
                }
              >
                Restore
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </DialogTrigger>
  );
}
