import {
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
} from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { DialogTrigger } from "react-aria-components";
import { toUserMessage } from "../../api/errors";
import type { Board, Role } from "../../api/gen";
import { mutations } from "../../api/mutations";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { FormError } from "../../ui/FormError";
import { RoleSelect } from "../../ui/RoleSelect";
import { SkeletonRows } from "../../ui/Skeleton";
import { boardMembersQuery, shareLinksQuery } from "./queries";

/** The Share button and its dialog. */
export function ShareDialog({ board }: { board: Board }) {
  return (
    <DialogTrigger>
      <Button variant="primary">Share</Button>
      <ShareBody board={board} />
    </DialogTrigger>
  );
}

/** The sharing dialog without a button. A menu item opens it, such as on a phone. */
export function ShareDialogPanel({
  board,
  isOpen,
  onOpenChange,
}: {
  board: Board;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  return (
    <ShareBody board={board} isOpen={isOpen} onOpenChange={onOpenChange} />
  );
}

function ShareBody({
  board,
  isOpen,
  onOpenChange,
}: {
  board: Board;
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
}) {
  return (
    <Dialog
      title={`Share ${board.name}`}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
    >
      <Suspense
        fallback={
          <SkeletonRows
            label="Loading the sharing settings."
            count={3}
            rowClassName="rounded-control h-11"
          />
        }
      >
        <ShareLinks boardId={board.id} />
        <BoardMembers board={board} />
      </Suspense>
    </Dialog>
  );
}

function ShareLinks({ boardId }: { boardId: string }) {
  const queryClient = useQueryClient();
  const links = useSuspenseInfiniteQuery(shareLinksQuery(boardId));
  const [role, setRole] = useState<Role>("editor");
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: shareLinksQuery(boardId).queryKey,
    });
  const onError = (failure: unknown) => setError(toUserMessage(failure));
  const create = useMutation({
    ...mutations.createShareLink(),
    onSuccess: async (link) => {
      setCreated(new URL(`/s/${link.token}`, window.location.origin).href);
      await refresh();
    },
    onError,
  });
  const revoke = useMutation({
    ...mutations.revokeShareLink(),
    onSuccess: refresh,
    onError,
  });
  const active = links.data.pages
    .flatMap((page) => page.items)
    .filter((link) => link.revoked_at === null);

  return (
    <section
      aria-labelledby="share-links-heading"
      className="flex flex-col gap-3"
    >
      <h3 id="share-links-heading" className="text-lg font-bold">
        Share links
      </h3>
      <div className="flex flex-wrap items-end gap-3">
        <RoleSelect
          label="Role for the new link"
          value={role}
          onChange={setRole}
        />
        <Button
          variant="primary"
          isPending={create.isPending}
          onPress={() =>
            create.mutate({ path: { board_id: boardId }, body: { role } })
          }
        >
          Create link
        </Button>
      </div>
      {created ? (
        <div className="flex flex-wrap items-center gap-2">
          <output
            aria-label="New share link"
            className="rounded-control border-line min-w-0 flex-1 truncate border px-2 py-1"
          >
            {created}
          </output>
          <Button onPress={() => void navigator.clipboard.writeText(created)}>
            Copy link
          </Button>
        </div>
      ) : null}
      <FormError message={error} />
      {active.length === 0 ? (
        <p>This board has no active share links.</p>
      ) : (
        <ul aria-label="Active share links" className="flex flex-col gap-2">
          {active.map((link) => (
            <li
              key={link.id}
              className="flex items-center justify-between gap-3"
            >
              <span className="capitalize">{link.role}</span>
              <span className="text-sm">
                {link.expires_at
                  ? `Expires ${new Date(link.expires_at).toLocaleString()}`
                  : "Does not expire"}
              </span>
              <Button
                variant="quiet"
                isPending={
                  revoke.isPending && revoke.variables.path.link_id === link.id
                }
                onPress={() =>
                  revoke.mutate({
                    path: { board_id: boardId, link_id: link.id },
                  })
                }
              >
                Revoke {link.role} link
              </Button>
            </li>
          ))}
        </ul>
      )}
      {links.hasNextPage ? (
        <Button
          onPress={() => void links.fetchNextPage()}
          isPending={links.isFetchingNextPage}
        >
          Show more links
        </Button>
      ) : null}
    </section>
  );
}

function BoardMembers({ board }: { board: Board }) {
  const queryClient = useQueryClient();
  const members = useSuspenseInfiniteQuery(boardMembersQuery(board.id));
  const canManage = board.capabilities.includes("member.manage");
  const [error, setError] = useState<string | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: boardMembersQuery(board.id).queryKey,
    });
  const onError = (failure: unknown) => setError(toUserMessage(failure));
  const setRole = useMutation({
    ...mutations.setBoardMember(),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({
    ...mutations.removeBoardMember(),
    onSuccess: refresh,
    onError,
  });
  const path = (userId: string) => ({ board_id: board.id, user_id: userId });

  return (
    <section
      aria-labelledby="board-members-heading"
      className="flex flex-col gap-3"
    >
      <h3 id="board-members-heading" className="text-lg font-bold">
        People with access
      </h3>
      <FormError message={error} />
      <ul aria-label="Board members" className="flex flex-col gap-2">
        {members.data.pages
          .flatMap((page) => page.items)
          .map((member) => (
            <li key={member.user.id} className="flex flex-wrap items-end gap-3">
              <Avatar user={member.user} />
              <span className="min-w-0 flex-1 font-bold">
                {member.user.name}
              </span>
              <RoleSelect
                hideLabel
                className="w-40"
                label={`Role for ${member.user.name}`}
                value={member.role}
                isDisabled={!canManage || setRole.isPending}
                onChange={(role) =>
                  setRole.mutate({ path: path(member.user.id), body: { role } })
                }
              />
              {canManage ? (
                <Button
                  variant="quiet"
                  isPending={
                    remove.isPending &&
                    remove.variables.path.user_id === member.user.id
                  }
                  onPress={() => remove.mutate({ path: path(member.user.id) })}
                >
                  Remove {member.user.name}
                </Button>
              ) : null}
            </li>
          ))}
      </ul>
      {members.hasNextPage ? (
        <Button
          onPress={() => void members.fetchNextPage()}
          isPending={members.isFetchingNextPage}
        >
          Show more people
        </Button>
      ) : null}
    </section>
  );
}
