import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { FieldError, Label, TextArea, TextField } from "react-aria-components";
import { zCommentInput } from "../../api/gen/zod.gen";
import { Button } from "../../ui/Button";
import { inputClass } from "../../ui/TextField";
import type { Member } from "../../api/gen";
import {
  completeMention,
  findMentionQuery,
  matchesMention,
  mentionToken,
} from "./mentions";
import { MentionList, optionId, useMentionSearch } from "./MentionSuggestions";

type CommentComposerProps = {
  boardId: string;
  label: string;
  submitLabel: string;
  initialBody?: string;
  isPending: boolean;
  /** Returns true when the comment saved, so the field clears. */
  onSubmit: (body: string) => Promise<boolean>;
  onCancel?: () => void;
};

export function CommentComposer({
  boardId,
  label,
  submitLabel,
  initialBody = "",
  isPending,
  onSubmit,
  onCancel,
}: CommentComposerProps) {
  const [body, setBody] = useState(initialBody);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  // Where the caret goes once a picked mention is in the field.
  const caretAfterPick = useRef<number | null>(null);
  const [caret, setCaret] = useState(initialBody.length);
  const [activeIndex, setActive] = useState(0);
  // The "@" that the user closed the list for with Escape. A new "@" opens it again.
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const suggestions = useMentionSearch(boardId);
  const mention = findMentionQuery(body, caret);
  const open = mention !== null && suggestions.isActive;
  // The search keeps the last list while it runs, so a name that no longer matches the letters is not offered.
  const members = suggestions.members.filter((member) =>
    matchesMention(member.user, mention?.query ?? ""),
  );
  const active = Math.min(activeIndex, Math.max(members.length - 1, 0));

  /** Takes the new text and caret, and starts or stops the search for a name after an "@". */
  function edit(value: string, at: number) {
    const next = findMentionQuery(value, at);
    setBody(value);
    setCaret(at);
    if (next === null) setClosedAt(null);
    if (next?.query !== mention?.query) setActive(0);
    suggestions.search(
      next !== null && next.start !== closedAt ? next.query : null,
    );
  }

  function pick(member: Member) {
    if (mention === null) return;
    const next = completeMention(
      body,
      caret,
      mention,
      mentionToken(member.user),
    );
    setBody(next.body);
    setCaret(next.caret);
    suggestions.search(null);
    caretAfterPick.current = next.caret;
  }

  useLayoutEffect(() => {
    const at = caretAfterPick.current;
    if (at === null) return;
    caretAfterPick.current = null;
    area.current?.focus();
    area.current?.setSelectionRange(at, at);
  }, [body]);

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      // Escape closes the list only. The popover or dialog around the field stays.
      event.preventDefault();
      event.stopPropagation();
      setClosedAt(mention.start);
      suggestions.search(null);
      return;
    }
    const chosen = members[active];
    if (chosen === undefined) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((active + step + members.length) % members.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      pick(chosen);
    }
  }

  async function submit() {
    const parsed = zCommentInput.safeParse({ body: body.trim() });
    if (!parsed.success) {
      setError("Type a comment of 1 to 4000 characters.");
      return;
    }
    setError(null);
    // The comment shows in the thread at once, so the field clears now and gets the text back on a failure.
    const sent = body;
    setBody("");
    if (!(await onSubmit(parsed.data.body)))
      setBody((current) => (current === "" ? sent : current));
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <TextField
        className="flex flex-col gap-1.5"
        value={body}
        onChange={(value) =>
          edit(value, area.current?.selectionStart ?? value.length)
        }
        isInvalid={error !== null}
        validationBehavior="aria"
      >
        <Label className="text-sm font-bold">{label}</Label>
        <TextArea
          ref={area}
          rows={3}
          className={`${inputClass} py-2`}
          aria-autocomplete="list"
          aria-controls={open && members.length > 0 ? listId : undefined}
          aria-activedescendant={
            open && members.length > 0 ? optionId(listId, active) : undefined
          }
          onKeyDown={onKeyDown}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onBlur={() => suggestions.search(null)}
        />
        <FieldError className="text-danger text-sm">{error}</FieldError>
      </TextField>
      {open ? (
        <MentionList
          id={listId}
          members={members}
          active={active}
          isFetching={suggestions.isFetching}
          onPick={pick}
        />
      ) : null}
      <div className="flex justify-end gap-2">
        {onCancel ? <Button onPress={onCancel}>Cancel</Button> : null}
        <Button type="submit" variant="primary" isPending={isPending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
