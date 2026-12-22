import { compareZ, readObjects } from "@mirro/board-model";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
} from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { DialogTrigger } from "react-aria-components";
import type * as Y from "yjs";
import {
  issueFieldErrors,
  toUserMessage,
  type FieldErrors,
} from "../../api/errors";
import type { Version } from "../../api/gen";
import { zSaveVersionBody } from "../../api/gen/zod.gen";
import { mutations } from "../../api/mutations";
import { relativeTime } from "../../lib/relativeTime";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { SkeletonRows } from "../../ui/Skeleton";
import { membersQuery, versionsQuery } from "./queries";
import { localRestores, RESTORE_WARNING, showRestored } from "./restore";
import { PreviewFrame, VersionPreview } from "./VersionPreview";

type HistoryPanelProps = {
  boardId: string;
  canSave: boolean;
  canRestore: boolean;
  /** The live board. The restore dialog shows it next to the version. */
  doc: Y.Doc | null;
};

export function HistoryPanel(props: HistoryPanelProps) {
  return (
    <Suspense
      fallback={
        <SkeletonRows
          label="Loading the saved versions."
          count={3}
          rowClassName="rounded-card h-[5.5rem]"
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

function Versions({ boardId, canSave, canRestore, doc }: HistoryPanelProps) {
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
              className="rounded-card border-line flex gap-3 border p-2"
            >
              <VersionPreview
                boardId={boardId}
                versionId={version.id}
                width={96}
                height={60}
                lazy
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-bold">
                  {version.name ?? kinds[version.kind]}
                </span>
                <span className="text-muted text-sm">
                  {kinds[version.kind]} · {author(version)} ·{" "}
                  {objectCount(version.object_count)}
                </span>
                <span className="flex items-center justify-between gap-2">
                  <time
                    dateTime={version.created_at}
                    title={new Date(version.created_at).toLocaleString()}
                    className="text-muted text-sm"
                  >
                    {relativeTime(version.created_at)}
                  </time>
                  {canRestore ? (
                    <RestoreDialog
                      boardId={boardId}
                      version={version}
                      doc={doc}
                    />
                  ) : null}
                </span>
              </div>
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

/** The previews in the restore dialog, in CSS pixels. */
const PREVIEW = { width: 360, height: 225 };

/** The board as it is when the dialog opens. Later edits do not redraw it while someone decides. */
function LiveBoardPreview({ doc }: { doc: Y.Doc }) {
  const [objects] = useState(() => readObjects(doc).sort(compareZ));
  return <PreviewFrame objects={objects} {...PREVIEW} fluid />;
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
  doc,
}: {
  boardId: string;
  version: Version;
  doc: Y.Doc | null;
}) {
  const queryClient = useQueryClient();
  const refresh = useRefreshVersions(boardId);
  const restore = useMutation({
    ...mutations.restoreVersion(),
    onMutate: () => {
      localRestores.add(version.id);
    },
    onSuccess: (result) =>
      showRestored(queryClient, boardId, result.pre_restore_version_id),
    onError: () => localRestores.take(version.id),
    // A failed restore can still have changed the board, so the list always refetches.
    onSettled: refresh,
  });
  const label = version.name ?? kinds[version.kind];

  return (
    <DialogTrigger onOpenChange={() => restore.reset()}>
      <Button size="sm" aria-label={`Restore ${label}`}>
        Restore
      </Button>
      <Dialog title={`Restore “${label}”?`} size="xl">
        {({ close }) => (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {doc === null ? null : (
                <figure className="flex flex-col gap-2">
                  <figcaption className="font-bold">Now</figcaption>
                  <LiveBoardPreview doc={doc} />
                </figure>
              )}
              <figure className="flex flex-col gap-2">
                <figcaption className="truncate font-bold">{label}</figcaption>
                <VersionPreview
                  boardId={boardId}
                  versionId={version.id}
                  {...PREVIEW}
                  fluid
                />
              </figure>
            </div>
            <p>{RESTORE_WARNING}</p>
            {restore.error ? (
              <FormError message={toUserMessage(restore.error)} />
            ) : null}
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
