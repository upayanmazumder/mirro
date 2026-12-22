import { useRef, useState } from "react";
import { FieldError, Label, TextArea, TextField } from "react-aria-components";
import { zCommentInput } from "../../api/gen/zod.gen";
import { Button } from "../../ui/Button";
import { inputClass } from "../../ui/TextField";
import { insertMention, mentionToken } from "./mentions";
import { MentionPicker } from "./MentionPicker";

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
      aria-label={label}
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <TextField
        className="flex flex-col gap-1.5"
        value={body}
        onChange={setBody}
        isInvalid={error !== null}
        validationBehavior="aria"
      >
        <Label className="text-sm font-bold">{label}</Label>
        <TextArea ref={area} rows={3} className={`${inputClass} py-2`} />
        <FieldError className="text-danger text-sm">{error}</FieldError>
      </TextField>
      <MentionPicker
        boardId={boardId}
        onPick={(user) => {
          const caret = area.current?.selectionStart ?? body.length;
          const next = insertMention(body, caret, mentionToken(user));
          setBody(next.body);
          requestAnimationFrame(() => {
            area.current?.focus();
            area.current?.setSelectionRange(next.caret, next.caret);
          });
        }}
      />
      <div className="flex justify-end gap-2">
        {onCancel ? <Button onPress={onCancel}>Cancel</Button> : null}
        <Button type="submit" variant="primary" isPending={isPending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
