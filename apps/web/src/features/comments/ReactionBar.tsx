import { SmilePlus } from "lucide-react";
import { Dialog, DialogTrigger, ToggleButton } from "react-aria-components";
import { toUserMessage } from "../../api/errors";
import type { Comment, Reaction } from "../../api/gen";
import { Button } from "../../ui/Button";
import { FormError } from "../../ui/FormError";
import { Popover } from "../../ui/Popover";
import { Tooltip } from "../../ui/Tooltip";
import { REACTION_INFO, REACTIONS, useReactionToggle } from "./reactions";

type ReactionBarProps = {
  boardId: string;
  comment: Comment;
  canReact: boolean;
};

const people = (count: number) =>
  count === 1 ? "1 person" : `${count} people`;

const chip =
  "rounded-full border-line bg-surface text-ink hovered:bg-paper selected:border-accent selected:bg-accent-soft disabled:opacity-70 inline-flex min-h-8 items-center gap-1 border px-2 text-sm transition-colors duration-(--dur-fast)";

/** The reactions under one comment. Each chip toggles this user's reaction. */
export function ReactionBar({ boardId, comment, canReact }: ReactionBarProps) {
  const toggle = useReactionToggle(boardId);
  const change = (reaction: Reaction, on: boolean) =>
    toggle.mutate({ commentId: comment.id, reaction, on });
  const mine = new Set(
    comment.reactions.filter((item) => item.mine).map((item) => item.reaction),
  );
  if (comment.reactions.length === 0 && !canReact) return null;

  return (
    <div className="flex flex-col gap-1">
      <ul aria-label="Reactions" className="flex flex-wrap items-center gap-1">
        {comment.reactions.map((item) => {
          const { emoji, label } = REACTION_INFO[item.reaction];
          return (
            <li key={item.reaction}>
              <ToggleButton
                aria-label={`${label}, ${people(item.count)}`}
                isSelected={item.mine}
                isDisabled={!canReact}
                onChange={(on) => change(item.reaction, on)}
                className={chip}
              >
                <span aria-hidden>{emoji}</span>
                <span className="tabular-nums">{item.count}</span>
              </ToggleButton>
            </li>
          );
        })}
        {canReact ? (
          <li>
            <DialogTrigger>
              <Tooltip label="Add reaction">
                <Button
                  variant="quiet"
                  size="sm"
                  isIconOnly
                  aria-label="Add reaction"
                  className="text-muted rounded-full!"
                >
                  <SmilePlus aria-hidden size={16} />
                </Button>
              </Tooltip>
              <Popover placement="top start">
                <Dialog aria-label="Add reaction" className="outline-none">
                  {({ close }) => (
                    <ul className="flex gap-1 p-1">
                      {REACTIONS.map((reaction) => (
                        <li key={reaction}>
                          <Button
                            variant="quiet"
                            isIconOnly
                            aria-label={REACTION_INFO[reaction].label}
                            aria-pressed={mine.has(reaction)}
                            className={`text-lg ${mine.has(reaction) ? "bg-accent-soft" : ""}`}
                            onPress={() => {
                              change(reaction, !mine.has(reaction));
                              close();
                            }}
                          >
                            <span aria-hidden>
                              {REACTION_INFO[reaction].emoji}
                            </span>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Dialog>
              </Popover>
            </DialogTrigger>
          </li>
        ) : null}
      </ul>
      {toggle.error ? (
        <FormError message={toUserMessage(toggle.error)} />
      ) : null}
    </div>
  );
}
