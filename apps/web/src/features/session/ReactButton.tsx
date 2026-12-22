import { SmilePlus } from "lucide-react";
import { Dialog, DialogTrigger, ToggleButton } from "react-aria-components";
import type * as Y from "yjs";
import { Button } from "../../ui/Button";
import { Popover } from "../../ui/Popover";
import { Tooltip } from "../../ui/Tooltip";
import { useObjectReactions } from "./hooks";
import { REACTIONS, reactedToAll, reactTo } from "./reactions";

interface ReactButtonProps {
  doc: Y.Doc;
  userId: string;
  /** The sticky notes to react to. */
  ids: readonly string[];
}

/** The React control of the selection toolbar: six reactions to pick from. */
export function ReactButton({ doc, userId, ids }: ReactButtonProps) {
  const snapshot = useObjectReactions(doc, userId);
  return (
    <DialogTrigger>
      <Tooltip label="React">
        <Button variant="quiet" size="sm" isIconOnly aria-label="React">
          <SmilePlus aria-hidden size={16} />
        </Button>
      </Tooltip>
      <Popover placement="bottom">
        <Dialog
          aria-label="Reactions"
          className="flex gap-1 p-1.5 outline-none"
        >
          {REACTIONS.map(({ id, emoji, name }) => (
            <ToggleButton
              key={id}
              aria-label={name}
              isSelected={reactedToAll(snapshot, ids, id)}
              onChange={() => reactTo(doc, userId, ids, id)}
              className="rounded-control hovered:bg-paper selected:bg-accent-soft focus-visible:outline-accent grid size-9 place-items-center text-xl outline-offset-1 focus-visible:outline-2 pointer-coarse:size-11"
            >
              <span aria-hidden>{emoji}</span>
            </ToggleButton>
          ))}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
