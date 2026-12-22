import {
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import type { CommentReaction, Reaction, ThreadList } from "../../api/gen";
import { mutations } from "../../api/mutations";
import { threadsQuery } from "./queries";

/** Emoji are content here, not icons, so each one has a spoken name. */
export const REACTION_INFO: Record<Reaction, { emoji: string; label: string }> =
  {
    thumbs_up: { emoji: "👍", label: "Thumbs up" },
    heart: { emoji: "❤️", label: "Heart" },
    tada: { emoji: "🎉", label: "Party" },
    smile: { emoji: "😄", label: "Smile" },
    thinking: { emoji: "🤔", label: "Thinking" },
    eyes: { emoji: "👀", label: "Eyes" },
  };

/** The API order of the reactions. */
export const REACTIONS = Object.keys(REACTION_INFO) as Reaction[];

/**
 * Adds or removes this user's reaction the way the server does: one per person,
 * zero counts dropped, and the API order kept.
 */
export function toggleReaction(
  reactions: readonly CommentReaction[],
  reaction: Reaction,
  on: boolean,
): CommentReaction[] {
  const current = reactions.find((item) => item.reaction === reaction);
  if ((current?.mine ?? false) === on) return [...reactions];
  const count = (current?.count ?? 0) + (on ? 1 : -1);
  const others = reactions.filter((item) => item.reaction !== reaction);
  const next = count > 0 ? [...others, { reaction, count, mine: on }] : others;
  return next.sort(
    (a, b) => REACTIONS.indexOf(a.reaction) - REACTIONS.indexOf(b.reaction),
  );
}

type Threads<P> = InfiniteData<ThreadList, P>;

/** The cached threads with one comment's reaction changed. */
function withReaction<P>(
  data: Threads<P>,
  commentId: string,
  reaction: Reaction,
  on: boolean,
): Threads<P> {
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((thread) => ({
        ...thread,
        comments: thread.comments.map((comment) =>
          comment.id === commentId
            ? {
                ...comment,
                reactions: toggleReaction(comment.reactions, reaction, on),
              }
            : comment,
        ),
      })),
    })),
  };
}

export type ReactionChange = {
  commentId: string;
  reaction: Reaction;
  on: boolean;
};

const addReaction = mutations.addCommentReaction().mutationFn;
const removeReaction = mutations.removeCommentReaction().mutationFn;

/**
 * Toggles a reaction at once and sends it after. A failure puts the old counts back.
 * Settling refetches, so other people's reactions from the same moment show too.
 */
export function useReactionToggle(boardId: string) {
  const queryClient = useQueryClient();
  const { queryKey } = threadsQuery(boardId);
  return useMutation({
    mutationFn: ({ commentId, reaction, on }: ReactionChange, context) => {
      const send = on ? addReaction : removeReaction;
      if (send === undefined)
        throw new Error("The generated mutation has no mutationFn.");
      return send({ path: { comment_id: commentId, reaction } }, context);
    },
    onMutate: async ({ commentId, reaction, on }) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData(queryKey);
      if (previous !== undefined)
        queryClient.setQueryData(
          queryKey,
          withReaction(previous, commentId, reaction, on),
        );
      return { previous };
    },
    onError: (_error, _change, context) => {
      if (context?.previous !== undefined)
        queryClient.setQueryData(queryKey, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}
