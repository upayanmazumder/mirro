import type { ReactNode } from "react";
import { Mo } from "../../ui/brand/Mo";
import {
  PAPER_FILLS,
  PaperBoard,
  StickyNote,
  type PaperFill,
} from "../../ui/Paper";

function Frame({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`border-muted/50 absolute rounded-sm border border-dashed ${className}`}
    >
      <span className="absolute top-1.5 left-2 text-xs font-bold">{label}</span>
      {children}
    </div>
  );
}

/** A non-interactive copy of a button, for drawings of the app. */
function FakeButton({
  primary = false,
  children,
}: {
  primary?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`rounded-control inline-flex min-h-8 items-center px-3 text-sm font-bold ${primary ? "bg-accent text-on-accent" : "border-line bg-surface border"}`}
    >
      {children}
    </span>
  );
}

function Initials({ name, fill }: { name: string; fill: PaperFill }) {
  return (
    <span
      className={`ring-surface inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-[#1f1b16] ring-2 ${PAPER_FILLS[fill]}`}
    >
      {name.charAt(0)}
    </span>
  );
}

export function UndoDrawing() {
  return (
    <div
      role="img"
      aria-label="A board before and after Mo grouped the notes, with an Undo for everyone button"
      className="flex flex-col gap-3"
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <PaperBoard className="rounded-card border-line h-44 border text-xs">
            <StickyNote className="top-3 left-[6%] size-14 -rotate-2 sm:size-16">
              Flaky test
            </StickyNote>
            <StickyNote
              fill="mint"
              className="top-7 left-[52%] size-14 rotate-1 sm:size-16"
            >
              Ship Friday
            </StickyNote>
            <StickyNote className="bottom-4 left-[16%] size-14 rotate-2 sm:size-16">
              Slow phone test
            </StickyNote>
            <StickyNote
              fill="mint"
              className="right-[6%] bottom-2 size-14 -rotate-1 sm:size-16"
            >
              Release notes
            </StickyNote>
          </PaperBoard>
          <span className="text-muted text-sm">Before</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <PaperBoard className="rounded-card border-line h-44 border text-xs">
            <Frame label="Tests" className="inset-y-3 left-3 w-[44%]">
              <StickyNote className="inset-x-2 top-8 h-14">
                Flaky test
              </StickyNote>
              <StickyNote className="inset-x-2 top-24 h-14">
                Slow phone test
              </StickyNote>
            </Frame>
            <Frame label="Releases" className="inset-y-3 right-3 w-[44%]">
              <StickyNote fill="mint" className="inset-x-2 top-8 h-14">
                Ship Friday
              </StickyNote>
              <StickyNote fill="mint" className="inset-x-2 top-24 h-14">
                Release notes
              </StickyNote>
            </Frame>
          </PaperBoard>
          <span className="text-muted text-sm">After</span>
        </div>
      </div>
      <div className="rounded-card border-line bg-raised shadow-float flex flex-wrap items-center gap-3 border p-3">
        <span className="flex grow items-center gap-3">
          <Mo pose="idle" size={40} />
          Mo grouped your notes: 4 notes changed
        </span>
        <FakeButton>Keep</FakeButton>
        <FakeButton primary>Undo for everyone</FakeButton>
      </div>
    </div>
  );
}

const VERSIONS = [
  { label: "Before cleanup", who: "Olive", when: "Today", fill: "sky" },
  { label: "After the retro", who: "Eddie", when: "Yesterday", fill: "mint" },
  { label: "First draft", who: "Olive", when: "Monday", fill: "sky" },
] as const;

const PREVIEW: readonly {
  label: string;
  fill: PaperFill;
  notes: readonly string[];
}[] = [
  {
    label: "Went well",
    fill: "mint",
    notes: ["Pairing on the parser", "New on-call guide"],
  },
  {
    label: "Could improve",
    fill: "tomato",
    notes: ["Flaky checkout test", "Long Tuesday meetings"],
  },
  { label: "Actions", fill: "butter", notes: ["Fix the flaky test"] },
];

export function HistoryDrawing() {
  return (
    <div
      role="img"
      aria-label="A list of saved versions next to a preview of the selected version"
      className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_3fr]"
    >
      <div className="rounded-card border-line bg-surface flex flex-col gap-1 border p-2">
        {VERSIONS.map((version, index) => (
          <div
            key={version.label}
            className={`rounded-control flex flex-wrap items-center gap-3 p-2 ${index === 0 ? "bg-accent-soft" : ""}`}
          >
            <Initials name={version.who} fill={version.fill} />
            <span className="flex min-w-0 grow flex-col">
              <span className="truncate font-bold">{version.label}</span>
              <span className="text-muted text-sm">
                {version.who}, {version.when}
              </span>
            </span>
            {index === 0 ? <FakeButton>Restore</FakeButton> : null}
          </div>
        ))}
      </div>
      <PaperBoard className="rounded-card border-line grid grid-cols-3 gap-3 border p-4 text-xs">
        {PREVIEW.map((column) => (
          <div key={column.label} className="flex flex-col gap-2">
            <span className="font-bold">{column.label}</span>
            {column.notes.map((note) => (
              <span
                key={note}
                className={`rounded-sticky shadow-paper flex min-h-16 items-center justify-center p-2 text-center leading-tight text-[#1f1b16] ${PAPER_FILLS[column.fill]}`}
              >
                {note}
              </span>
            ))}
          </div>
        ))}
      </PaperBoard>
    </div>
  );
}

export function CommentsDrawing() {
  return (
    <div
      role="img"
      aria-label="A comment pinned to a sticky note, where Olive mentions Eddie"
    >
      <PaperBoard className="rounded-card border-line h-64 border text-xs">
        <StickyNote className="top-8 left-6 h-28 w-36 text-sm">
          Checkout takes 4 steps
        </StickyNote>
        <StickyNote fill="lilac" className="top-40 left-16 h-16 w-28">
          Add guest checkout
        </StickyNote>
        <span className="absolute top-5 left-38">
          <Initials name="Olive" fill="sky" />
        </span>
        <div className="rounded-card border-line bg-raised shadow-float absolute top-12 right-4 left-48 flex flex-col gap-2 border p-3 text-sm">
          <span className="flex items-center gap-2 font-bold">
            <Initials name="Olive" fill="sky" />
            Olive
          </span>
          <span>
            <span className="text-accent font-bold">@Eddie</span> can we cut
            this to 2 steps?
          </span>
        </div>
      </PaperBoard>
    </div>
  );
}
