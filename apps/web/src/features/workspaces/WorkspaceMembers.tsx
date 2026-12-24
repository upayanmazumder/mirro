import {
  useMutation,
  useQueryClient,
  useSuspenseInfiniteQuery,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  issueFieldErrors,
  toUserMessage,
  type FieldErrors,
} from "../../api/errors";
import type { Role } from "../../api/gen";
import { listBoardsInfiniteQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { zAddWorkspaceMemberBody } from "../../api/gen/zod.gen";
import { mutations } from "../../api/mutations";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { RoleSelect } from "../../ui/RoleSelect";
import { Skeleton } from "../../ui/Skeleton";
import { TextField } from "../../ui/TextField";
import { useUser } from "../auth/useUser";
import {
  workspaceMembersQuery,
  workspaceQuery,
  workspacesQuery,
} from "./queries";

/**
 * A person who removed themselves can no longer read this workspace, so the page goes home first.
 * Its queries go after that, because a refetch on the open page would fail and show the error page.
 */
function useLeave(workspaceId: string) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await queryClient.invalidateQueries({
      queryKey: workspacesQuery().queryKey,
    });
    await navigate({ to: "/", replace: true });
    for (const queryKey of [
      workspaceQuery(workspaceId).queryKey,
      workspaceMembersQuery(workspaceId).queryKey,
      listBoardsInfiniteQueryKey({ path: { workspace_id: workspaceId } }),
    ])
      queryClient.removeQueries({ queryKey });
  };
}

/** Member rows with the size of the loaded ones. */
export function MembersSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-2">
      {Array.from({ length: 3 }, (_, index) => (
        <Skeleton key={index} className="rounded-card h-[74px]" />
      ))}
    </div>
  );
}

export function WorkspaceMembers({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  const members = useSuspenseInfiniteQuery(workspaceMembersQuery(workspaceId));
  const canManage = workspace.capabilities.includes("member.manage");
  const userId = useUser()?.id;
  const loaded = members.data.pages.flatMap((page) => page.items);
  // The server enforces the rule across all pages. The page can only see the loaded ones.
  const soleOwner =
    !members.hasNextPage &&
    loaded.filter((member) => member.role === "owner").length === 1;
  const [error, setError] = useState<string | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: workspaceMembersQuery(workspaceId).queryKey,
    });
  const onError = (failure: unknown) => setError(toUserMessage(failure));

  const setRole = useMutation({
    ...mutations.setWorkspaceMember(),
    onSuccess: refresh,
    onError,
  });
  const leave = useLeave(workspaceId);
  const remove = useMutation({
    ...mutations.removeWorkspaceMember(),
    onSuccess: (_data, { path }) =>
      path.user_id === userId ? leave() : refresh(),
    onError,
  });
  const path = (userId: string) => ({
    workspace_id: workspaceId,
    user_id: userId,
  });

  return (
    <div className="flex flex-col gap-6">
      {canManage ? (
        <AddMemberForm workspaceId={workspaceId} onAdded={refresh} />
      ) : null}
      <FormError message={error} />
      <ul aria-label="Members" className="flex flex-col gap-2">
        {loaded.map((member) => {
          const isYou = member.user.id === userId;
          const lastOwner = isYou && member.role === "owner" && soleOwner;
          return (
            <li
              key={member.user.id}
              className="rounded-card border-line bg-surface shadow-paper flex flex-wrap items-center gap-3 border p-3"
            >
              <Avatar user={member.user} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-bold">{member.user.name}</span>
                {member.user.email && (
                  <span className="text-sm">{member.user.email}</span>
                )}
              </div>
              <RoleSelect
                hideLabel
                className="w-40"
                label={`Role for ${member.user.name}`}
                value={member.role}
                isDisabled={!canManage || lastOwner || setRole.isPending}
                onChange={(role) =>
                  setRole.mutate({ path: path(member.user.id), body: { role } })
                }
              />
              {canManage && !lastOwner ? (
                <Button
                  variant="quiet"
                  isPending={
                    remove.isPending &&
                    remove.variables.path.user_id === member.user.id
                  }
                  onPress={() => remove.mutate({ path: path(member.user.id) })}
                >
                  {isYou ? "Leave workspace" : `Remove ${member.user.name}`}
                </Button>
              ) : null}
              {lastOwner ? (
                <p className="text-muted basis-full text-sm">
                  You are the only owner. To change your role or leave, make
                  another member an owner first.
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {members.hasNextPage ? (
        <Button
          onPress={() => void members.fetchNextPage()}
          isPending={members.isFetchingNextPage}
        >
          Show more members
        </Button>
      ) : null}
    </div>
  );
}

function AddMemberForm({
  workspaceId,
  onAdded,
}: {
  workspaceId: string;
  onAdded: () => Promise<void>;
}) {
  const [role, setRole] = useState<Role>("editor");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const add = useMutation({
    ...mutations.addWorkspaceMember(),
    onSuccess: onAdded,
    onError: (error) => setFieldErrors(error.fieldErrors),
  });

  function submit(values: Record<string, string>) {
    const parsed = zAddWorkspaceMemberBody.safeParse({
      email: values.email,
      role,
    });
    if (!parsed.success) {
      setFieldErrors(issueFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    add.mutate({ path: { workspace_id: workspaceId }, body: parsed.data });
  }

  return (
    <Form label="Add a member" errors={fieldErrors} onSubmit={submit}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-56 flex-1">
          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            isRequired
          />
        </div>
        <RoleSelect label="Role" value={role} onChange={setRole} />
        {/* The margin equals a field label: one 24px line (text-base, leading 1.5) plus the 6px gap. */}
        <div className="mt-[1.875rem]">
          <Button type="submit" variant="primary" isPending={add.isPending}>
            Add member
          </Button>
        </div>
      </div>
      <FormError
        message={
          add.error && Object.keys(add.error.fieldErrors).length === 0
            ? add.error.message
            : null
        }
      />
    </Form>
  );
}
