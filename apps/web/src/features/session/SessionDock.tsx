import { Ellipsis, Timer, Vote } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  Dialog,
  DialogTrigger,
  Input,
  Label,
  NumberField,
  RadioButton,
  RadioField,
  RadioGroup,
} from "react-aria-components";
import type * as Y from "yjs";
import { Button } from "../../ui/Button";
import { inputClass } from "../../ui/TextField";
import { Popover } from "../../ui/Popover";
import { Tooltip } from "../../ui/Tooltip";
import { useTimer, useVoting } from "./hooks";
import { TIMER_PRESETS_MINUTES, startTimer, stopTimer } from "./timer";
import {
  DEFAULT_VOTES,
  MAX_VOTES,
  MIN_VOTES,
  clearVoting,
  endVoting,
  startVoting,
} from "./votes";

interface SessionDockProps {
  doc: Y.Doc;
  userId: string;
}

interface PanelProps extends SessionDockProps {
  /** Closes the popover that holds the panel. */
  close: () => void;
}

const iconButton = "pointer-coarse:size-11";
const panelClass = "flex w-64 flex-col gap-3 p-4 outline-none";

/** The controls to start and end a round of voting. */
function VotePanel({ doc, userId, close }: PanelProps) {
  const { voting } = useVoting(doc, userId);
  const [perPerson, setPerPerson] = useState(DEFAULT_VOTES);
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-xl">Vote on notes</h2>
      {voting?.active ? (
        <>
          <p className="text-muted text-sm">
            {`Everyone gets ${voting.perPerson} ${voting.perPerson === 1 ? "vote" : "votes"}. Select a note to vote.`}
          </p>
          <Button
            variant="primary"
            onPress={() => {
              endVoting(doc);
              close();
            }}
          >
            End voting
          </Button>
        </>
      ) : (
        <>
          <NumberField
            value={perPerson}
            onChange={(value) =>
              setPerPerson(Number.isNaN(value) ? DEFAULT_VOTES : value)
            }
            minValue={MIN_VOTES}
            maxValue={MAX_VOTES}
            className="flex flex-col gap-1.5"
          >
            <Label className="font-bold">Votes per person</Label>
            <Input className={`${inputClass} min-h-11`} />
          </NumberField>
          <Button
            variant="primary"
            onPress={() => {
              startVoting(doc, userId, perPerson);
              close();
            }}
          >
            Start voting
          </Button>
          {voting?.revealed ? (
            <Button
              variant="quiet"
              onPress={() => {
                clearVoting(doc);
                close();
              }}
            >
              Clear votes
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}

/** The controls to start, restart and stop the shared timer. */
function TimerPanel({ doc, userId, close }: PanelProps) {
  const timer = useTimer(doc);
  const [minutes, setMinutes] = useState("3");
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-xl">Timer</h2>
      <RadioGroup
        aria-label="Timer length"
        orientation="horizontal"
        value={minutes}
        onChange={setMinutes}
        className="flex gap-1"
      >
        {TIMER_PRESETS_MINUTES.map((preset) => (
          <RadioField
            key={preset}
            value={String(preset)}
            className="flex flex-1"
          >
            <RadioButton className="rounded-control border-line text-ink hovered:bg-paper selected:border-accent selected:bg-accent-soft focus-visible:outline-accent flex min-h-10 flex-1 items-center justify-center border text-sm font-bold outline-offset-2 focus-visible:outline-2 pointer-coarse:min-h-11">
              {preset} min
            </RadioButton>
          </RadioField>
        ))}
      </RadioGroup>
      <Button
        variant="primary"
        onPress={() => {
          startTimer(doc, userId, Number(minutes) * 60_000);
          close();
        }}
      >
        {timer === null ? "Start timer" : "Restart timer"}
      </Button>
      {timer === null ? null : (
        <Button
          variant="quiet"
          onPress={() => {
            stopTimer(doc);
            close();
          }}
        >
          Stop timer
        </Button>
      )}
    </div>
  );
}

/** The Vote and Timer buttons of the tool dock. Only people who can edit the board get them. */
export function SessionDock({ doc, userId }: SessionDockProps) {
  const { voting } = useVoting(doc, userId);
  const timer = useTimer(doc);
  return (
    <>
      <DialogTrigger>
        <Tooltip label="Vote">
          <Button
            variant="quiet"
            isIconOnly
            aria-label="Vote"
            className={`${iconButton} ${voting?.active ? "bg-accent-soft" : ""}`}
          >
            <Vote aria-hidden size={20} />
          </Button>
        </Tooltip>
        <Popover placement="top">
          <Dialog aria-label="Vote on notes" className={panelClass}>
            {({ close }) => (
              <VotePanel doc={doc} userId={userId} close={close} />
            )}
          </Dialog>
        </Popover>
      </DialogTrigger>
      <DialogTrigger>
        <Tooltip label="Timer">
          <Button
            variant="quiet"
            isIconOnly
            aria-label="Timer"
            className={`${iconButton} ${timer === null ? "" : "bg-accent-soft"}`}
          >
            <Timer aria-hidden size={20} />
          </Button>
        </Tooltip>
        <Popover placement="top">
          <Dialog aria-label="Timer" className={panelClass}>
            {({ close }) => (
              <TimerPanel doc={doc} userId={userId} close={close} />
            )}
          </Dialog>
        </Popover>
      </DialogTrigger>
    </>
  );
}

interface SessionMoreProps extends SessionDockProps {
  /** Controls that the page adds above Vote and Timer, such as the drawing tools. */
  tools?: (close: () => void) => ReactNode;
}

/**
 * One More button for phones, where the dock has no room for Vote, Timer and most drawing tools.
 * It opens all of them in one popover.
 */
export function SessionMore({ doc, userId, tools }: SessionMoreProps) {
  const { voting } = useVoting(doc, userId);
  const timer = useTimer(doc);
  const busy = voting?.active === true || timer !== null;
  return (
    <DialogTrigger>
      <Tooltip label="More">
        <Button
          variant="quiet"
          isIconOnly
          aria-label="More"
          className={`${iconButton} max-md:size-11 ${busy ? "bg-accent-soft" : ""}`}
        >
          <Ellipsis aria-hidden size={20} />
        </Button>
      </Tooltip>
      <Popover placement="top">
        <Dialog
          aria-label="More"
          className={`${panelClass} max-h-[70dvh] gap-5 overflow-y-auto`}
        >
          {({ close }) => (
            <>
              {tools?.(close)}
              <VotePanel doc={doc} userId={userId} close={close} />
              <TimerPanel doc={doc} userId={userId} close={close} />
            </>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
