import { Timer, Vote } from "lucide-react";
import { useState } from "react";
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

const iconButton = "pointer-coarse:size-11";

function VotePopover({ doc, userId }: SessionDockProps) {
  const { voting } = useVoting(doc, userId);
  const [perPerson, setPerPerson] = useState(DEFAULT_VOTES);
  return (
    <Dialog
      aria-label="Dot voting"
      className="flex w-64 flex-col gap-3 p-4 outline-none"
    >
      {({ close }) => (
        <>
          <h2 className="text-xl">Dot voting</h2>
          {voting?.active ? (
            <>
              <p className="text-muted text-sm">
                Everyone has {voting.perPerson} votes. Click a note to vote.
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
        </>
      )}
    </Dialog>
  );
}

function TimerPopover({ doc, userId }: SessionDockProps) {
  const timer = useTimer(doc);
  const [minutes, setMinutes] = useState("3");
  return (
    <Dialog
      aria-label="Timer"
      className="flex w-64 flex-col gap-3 p-4 outline-none"
    >
      {({ close }) => (
        <>
          <h2 className="text-xl">Timer</h2>
          <RadioGroup
            aria-label="Length"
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
                <RadioButton className="rounded-control border-line text-ink hovered:bg-paper selected:border-accent selected:bg-accent-soft focus-visible:outline-accent flex min-h-10 flex-1 cursor-default items-center justify-center border text-sm font-bold outline-offset-2 focus-visible:outline-2">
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
            {timer === null ? "Start" : "Restart"}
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
        </>
      )}
    </Dialog>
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
          <VotePopover doc={doc} userId={userId} />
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
          <TimerPopover doc={doc} userId={userId} />
        </Popover>
      </DialogTrigger>
    </>
  );
}
