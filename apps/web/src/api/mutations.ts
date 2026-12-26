import type {
  MutationFunctionContext,
  UseMutationOptions,
} from "@tanstack/react-query";
import {
  acceptShareLinkMutation,
  addCommentReactionMutation,
  addWorkspaceMemberMutation,
  cancelAiJobMutation,
  createAiJobMutation,
  createBoardMutation,
  createCommentMutation,
  createShareLinkMutation,
  createThreadMutation,
  createWorkspaceMutation,
  deleteBoardMutation,
  deleteCommentMutation,
  deleteWorkspaceMutation,
  loginMutation,
  readNotificationsMutation,
  removeBoardMemberMutation,
  removeCommentReactionMutation,
  removeWorkspaceMemberMutation,
  restoreVersionMutation,
  restoreBoardMutation,
  revertAiJobMutation,
  revokeShareLinkMutation,
  saveVersionMutation,
  setBoardMemberMutation,
  setWorkspaceMemberMutation,
  signupMutation,
  updateBoardMutation,
  updateCommentMutation,
  updateMeMutation,
  updateThreadMutation,
  updateWorkspaceMutation,
} from "./gen/@tanstack/react-query.gen";
import type { ApiError } from "./errors";

type Variables = { headers?: object };

/** Every mutation that asks Mo for something uses this key, so the AI panel can tell that a request is on its way. */
export const AI_JOB_CREATE = ["ai-job", "create"] as const;

/** The client error interceptor turns every failure into an ApiError, so the wrappers state that type. */
function normalized<TData, TError, TVariables>(
  options: UseMutationOptions<TData, TError, TVariables>,
): UseMutationOptions<TData, ApiError, TVariables> {
  return options as unknown as UseMutationOptions<TData, ApiError, TVariables>;
}

/** A press of the same Mo action with the same input inside this time shares one Idempotency-Key. */
const AI_REPEAT_MS = 5000;

/** The recent keys of Mo requests by their content. It lives at module level, because each render builds new options. */
const recentAiKeys = new Map<string, { key: string; at: number }>();

function repeatKey(variables: object, now: number): string {
  for (const [content, entry] of recentAiKeys)
    if (now - entry.at > AI_REPEAT_MS) recentAiKeys.delete(content);
  const content = JSON.stringify(variables);
  const known = recentAiKeys.get(content);
  if (known) return known.key;
  const key = crypto.randomUUID();
  recentAiKeys.set(content, { key, at: now });
  return key;
}

/**
 * Gives each user action one Idempotency-Key. Retries reuse the same variables object, so they reuse the key.
 * With `repeat`, a rapid second press with the same input also reuses the key, so the server drops the copy.
 */
function idempotent<TData, TError, TVariables extends Variables>(
  options: UseMutationOptions<TData, TError, TVariables>,
  repeat = false,
): UseMutationOptions<TData, ApiError, TVariables> {
  const keys = new WeakMap<TVariables, string>();
  const run = options.mutationFn;
  if (!run) throw new Error("The generated mutation has no mutationFn.");
  return normalized({
    ...options,
    mutationFn: (variables: TVariables, context: MutationFunctionContext) => {
      let key = keys.get(variables);
      if (!key) {
        key = repeat ? repeatKey(variables, Date.now()) : crypto.randomUUID();
        keys.set(variables, key);
      }
      return run(
        {
          ...variables,
          headers: { ...variables.headers, "Idempotency-Key": key },
        },
        context,
      );
    },
  });
}

export const mutations = {
  login: () => normalized(loginMutation()),
  updateMe: () => normalized(updateMeMutation()),
  restoreBoard: () => normalized(restoreBoardMutation()),
  addCommentReaction: () => normalized(addCommentReactionMutation()),
  removeCommentReaction: () => normalized(removeCommentReactionMutation()),
  signup: () => idempotent(signupMutation()),
  createWorkspace: () => idempotent(createWorkspaceMutation()),
  updateWorkspace: () => normalized(updateWorkspaceMutation()),
  addWorkspaceMember: () => normalized(addWorkspaceMemberMutation()),
  setWorkspaceMember: () => normalized(setWorkspaceMemberMutation()),
  removeWorkspaceMember: () => normalized(removeWorkspaceMemberMutation()),
  deleteWorkspace: () => normalized(deleteWorkspaceMutation()),
  createBoard: () => idempotent(createBoardMutation()),
  updateBoard: () => normalized(updateBoardMutation()),
  deleteBoard: () => normalized(deleteBoardMutation()),
  setBoardMember: () => normalized(setBoardMemberMutation()),
  removeBoardMember: () => normalized(removeBoardMemberMutation()),
  createShareLink: () => idempotent(createShareLinkMutation()),
  revokeShareLink: () => normalized(revokeShareLinkMutation()),
  acceptShareLink: () => normalized(acceptShareLinkMutation()),
  readNotifications: () => normalized(readNotificationsMutation()),
  saveVersion: () => idempotent(saveVersionMutation()),
  restoreVersion: () => normalized(restoreVersionMutation()),
  createThread: () => idempotent(createThreadMutation()),
  updateThread: () => normalized(updateThreadMutation()),
  createComment: () => idempotent(createCommentMutation()),
  updateComment: () => normalized(updateCommentMutation()),
  deleteComment: () => normalized(deleteCommentMutation()),
  createAiJob: () => ({
    ...idempotent(createAiJobMutation(), true),
    mutationKey: AI_JOB_CREATE,
  }),
  cancelAiJob: () => normalized(cancelAiJobMutation()),
  revertAiJob: () => normalized(revertAiJobMutation()),
};
