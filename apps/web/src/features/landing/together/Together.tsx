import { useRef, type CSSProperties, type ReactNode } from "react";
import { PaperBoard, PAPER_FILLS } from "../../../ui/Paper";
import { ringStyle } from "../../../lib/cursorColors";
import { Portrait } from "./Portrait";
import {
  ARROW_HEAD_PATH,
  ARROW_PATH,
  FRAME,
  NOTES,
  PEOPLE,
  type Person,
} from "./script";
import "./together.css";
import { usePlayback } from "./usePlayback";

const ALT =
  "Four people edit one board at once. Each has a named cursor in their own color.";

/** Custom properties are numbers in scene units, and `together.css` scales them. */
const vars = (values: Record<string, string | number>) =>
  values as unknown as CSSProperties;

function Cursor({ person }: { person: Person }) {
  return (
    <div
      data-cursor={person.id}
      className="together-cursor"
      style={vars({ "--x": 0, "--y": 0 })}
    >
      <svg viewBox="0 0 20 28">
        <path
          d="M1.5 1.5 L1.5 22 L7 17.2 L10.6 25.4 L14 23.9 L10.4 15.9 L17.6 15.9 Z"
          fill={person.color}
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
      <span className="together-tag" style={vars({ "--tag": person.color })}>
        {person.name}
      </span>
    </div>
  );
}

/**
 * The "Work together" content: a short text, who is here, and a drawn board where they work at once.
 * The board is one picture with one text alternative. The motion lives in `usePlayback`.
 * The markup is the start frame.
 */
export function Together({ children }: { children: ReactNode }) {
  const scene = useRef<HTMLDivElement>(null);
  usePlayback(scene);
  const mei = PEOPLE.find((person) => person.id === "mei");
  return (
    <div className="grid gap-8 md:grid-cols-[2fr_3fr] md:items-center md:gap-16 [&>*]:min-w-0">
      <div className="flex flex-col gap-8">
        {children}
        <div aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-3 p-1">
          {PEOPLE.map((person) => (
            <div key={person.id} className="flex flex-col items-center gap-2">
              <span className="rounded-full" style={ringStyle(person.color)}>
                <Portrait person={person.id} size={52} />
              </span>
              <span className="text-sm font-bold">{person.name}</span>
            </div>
          ))}
        </div>
      </div>
      <div role="img" aria-label={ALT} className="together">
        <PaperBoard className="together-board rounded-card border-line shadow-float border">
          <div aria-hidden="true" ref={scene} className="absolute inset-0">
            <div className="together-frame">
              <span>{FRAME.label}</span>
            </div>
            {NOTES.map((note) => (
              <div
                key={note.id}
                data-note={note.id}
                className={`together-note ${PAPER_FILLS[note.fill]}`}
                style={vars({ "--x": note.x, "--y": note.y, "--r": note.rot })}
              >
                {note.id === "phones" ? (
                  <>
                    <span data-typed />
                    <span className="together-caret" />
                  </>
                ) : (
                  note.text
                )}
              </div>
            ))}
            <svg className="together-arrow" viewBox="0 0 640 480">
              <path
                data-arrow
                d={ARROW_PATH}
                pathLength={1}
                strokeDasharray="1 1"
                strokeDashoffset={1}
                stroke={mei?.color}
                strokeWidth="4"
                opacity="0"
              />
              <path
                data-arrow-head
                d={ARROW_HEAD_PATH}
                stroke={mei?.color}
                strokeWidth="4"
                opacity="0"
              />
            </svg>
            {PEOPLE.map((person) => (
              <Cursor key={person.id} person={person} />
            ))}
          </div>
        </PaperBoard>
      </div>
    </div>
  );
}
