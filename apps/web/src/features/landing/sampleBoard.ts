import {
  compareZ,
  createObject,
  deleteObjects,
  keyAbove,
  objectsMap,
  readObjects,
  updateObject,
  type BoardObject,
  type Point,
  type Rect,
} from "@mirro/board-model";
import * as Y from "yjs";

/** The sample board lives only in this tab. Nothing is sent to the server. */
const SAMPLE_USER = "sample";

const NOTE_W = 160;
const NOTE_H = 112;
const GAP = 12;
const FRAME_PAD = 16;
const FRAME_LABEL = 40;
const NOTE_TEXT_SIZE = 18;
const FRAME_TEXT_SIZE = 18;

type GroupId = "releases" | "tests" | "meetings";

export const GROUPS: readonly { id: GroupId; label: string }[] = [
  { id: "releases", label: "Releases" },
  { id: "tests", label: "Tests" },
  { id: "meetings", label: "Meetings" },
];

// The sticky fills from the design tokens. The colors do not follow the groups, so Mo has to read the words.
const BUTTER = "#ffe38a";
const TOMATO = "#ffb4a2";
const MINT = "#b6e8c8";
const SKY = "#b8d8ff";

/** Listed in the order of the scattered places, so the groups start mixed. */
const NOTES: readonly {
  id: string;
  text: string;
  group: GroupId;
  fill: string;
}[] = [
  {
    id: "n1",
    text: "Release went out on Friday",
    group: "releases",
    fill: BUTTER,
  },
  { id: "n2", text: "Flaky checkout test", group: "tests", fill: SKY },
  {
    id: "n3",
    text: "Too many meetings on Tuesday",
    group: "meetings",
    fill: TOMATO,
  },
  { id: "n4", text: "Add tests for the parser", group: "tests", fill: BUTTER },
  { id: "n5", text: "Move standup to 10:00", group: "meetings", fill: MINT },
  {
    id: "n6",
    text: "Write release notes sooner",
    group: "releases",
    fill: SKY,
  },
  { id: "n7", text: "Keep demos short", group: "meetings", fill: BUTTER },
  { id: "n8", text: "No rollback this time", group: "releases", fill: TOMATO },
  { id: "n9", text: "Test on a slow phone", group: "tests", fill: MINT },
];

export const NOTE_COUNT = NOTES.length;

/** Wide boards put the groups side by side. Narrow boards stack them, so the text stays readable. */
export type SampleLayout = "wide" | "narrow";

interface LayoutSpec {
  size: { w: number; h: number };
  scatter: readonly Point[];
  frame: (index: number) => Rect;
  slot: (frame: Rect, index: number) => Point;
}

const LAYOUTS: Record<SampleLayout, LayoutSpec> = {
  wide: {
    size: { w: 960, h: 470 },
    scatter: [
      { x: 40, y: 28 },
      { x: 250, y: 64 },
      { x: 486, y: 22 },
      { x: 724, y: 52 },
      { x: 104, y: 206 },
      { x: 372, y: 196 },
      { x: 628, y: 222 },
      { x: 226, y: 340 },
      { x: 760, y: 334 },
    ],
    frame: (index) => ({
      x: 144 + index * (NOTE_W + 2 * FRAME_PAD + 48),
      y: 18,
      w: NOTE_W + 2 * FRAME_PAD,
      h: FRAME_LABEL + 3 * NOTE_H + 2 * GAP + FRAME_PAD,
    }),
    slot: (frame, index) => ({
      x: frame.x + FRAME_PAD,
      y: frame.y + FRAME_LABEL + index * (NOTE_H + GAP),
    }),
  },
  narrow: {
    size: { w: 560, h: 560 },
    scatter: [
      { x: 14, y: 18 },
      { x: 206, y: 30 },
      { x: 386, y: 12 },
      { x: 30, y: 200 },
      { x: 200, y: 214 },
      { x: 384, y: 192 },
      { x: 10, y: 392 },
      { x: 214, y: 380 },
      { x: 390, y: 400 },
    ],
    frame: (index) => ({
      x: 12,
      y: 12 + index * (FRAME_LABEL + NOTE_H + FRAME_PAD + 16),
      w: 3 * NOTE_W + 2 * GAP + 2 * FRAME_PAD,
      h: FRAME_LABEL + NOTE_H + FRAME_PAD,
    }),
    slot: (frame, index) => ({
      x: frame.x + FRAME_PAD + index * (NOTE_W + GAP),
      y: frame.y + FRAME_LABEL,
    }),
  },
};

export function sampleSize(layout: SampleLayout): { w: number; h: number } {
  return LAYOUTS[layout].size;
}

/** A new board with the nine notes in their scattered places. */
export function createSampleDoc(layout: SampleLayout): Y.Doc {
  const doc = new Y.Doc();
  const { scatter } = LAYOUTS[layout];
  NOTES.forEach((note, index) => {
    const at = scatter[index] ?? { x: 0, y: 0 };
    createObject(
      doc,
      {
        type: "sticky",
        ...at,
        w: NOTE_W,
        h: NOTE_H,
        text: note.text,
        style: { fontSize: NOTE_TEXT_SIZE, fill: note.fill },
      },
      { createdBy: SAMPLE_USER, id: note.id },
    );
  });
  return doc;
}

/** The objects back to front. */
export function sampleObjects(doc: Y.Doc): BoardObject[] {
  return readObjects(doc).sort(compareZ);
}

/** Puts a note on top, so the note that the visitor picks up covers the others. */
export function raiseNote(doc: Y.Doc, id: string): void {
  const keys = readObjects(doc).map((object) => object.z);
  updateObject(doc, id, { z: keyAbove(keys) });
}

/** Moves a note by a step and keeps it inside the board. */
export function moveNote(
  doc: Y.Doc,
  layout: SampleLayout,
  id: string,
  to: Point,
): void {
  const { w, h } = LAYOUTS[layout].size;
  updateObject(doc, id, {
    x: Math.round(Math.min(Math.max(to.x, 0), w - NOTE_W)),
    y: Math.round(Math.min(Math.max(to.y, 0), h - NOTE_H)),
  });
}

export interface Arrangement {
  notes: Map<string, Point>;
  frames: (Rect & { id: string; label: string })[];
}

/** Where each note goes when Mo groups them, with one labeled frame for each group. */
export function groupedArrangement(layout: SampleLayout): Arrangement {
  const spec = LAYOUTS[layout];
  const notes = new Map<string, Point>();
  const frames = GROUPS.map((group, index) => {
    const frame = spec.frame(index);
    NOTES.filter((note) => note.group === group.id).forEach((note, slot) =>
      notes.set(note.id, spec.slot(frame, slot)),
    );
    return { ...frame, id: `frame-${group.id}`, label: group.label };
  });
  return { notes, frames };
}

/** The scattered places that the board starts with. */
export function scatteredArrangement(layout: SampleLayout): Arrangement {
  const { scatter } = LAYOUTS[layout];
  return {
    notes: new Map(
      NOTES.map((note, index) => [note.id, scatter[index] ?? { x: 0, y: 0 }]),
    ),
    frames: [],
  };
}

/** Adds the group frames below the notes. */
export function addFrames(doc: Y.Doc, frames: Arrangement["frames"]): void {
  doc.transact(() => {
    for (const frame of frames)
      createObject(
        doc,
        {
          type: "frame",
          x: frame.x,
          y: frame.y,
          w: frame.w,
          h: frame.h,
          text: frame.label,
          // Below every note, so the notes stay on top while they move in.
          z: "0",
          style: { fontSize: FRAME_TEXT_SIZE },
        },
        { createdBy: SAMPLE_USER, id: frame.id },
      );
  });
}

export function removeFrames(doc: Y.Doc): void {
  const ids = [...objectsMap(doc).keys()].filter((id) =>
    id.startsWith("frame-"),
  );
  if (ids.length > 0) deleteObjects(doc, ids);
}

/** Puts every note part of the way from `from` to `to`, in one transaction. */
export function placeBetween(
  doc: Y.Doc,
  from: ReadonlyMap<string, Point>,
  to: ReadonlyMap<string, Point>,
  t: number,
): void {
  doc.transact(() => {
    for (const [id, end] of to) {
      const start = from.get(id) ?? end;
      updateObject(doc, id, {
        x: Math.round(start.x + (end.x - start.x) * t),
        y: Math.round(start.y + (end.y - start.y) * t),
      });
    }
  });
}

/** The current place of every note. */
export function notePlaces(doc: Y.Doc): Map<string, Point> {
  return new Map(
    readObjects(doc)
      .filter((object) => object.type === "sticky")
      .map((object) => [object.id, { x: object.x, y: object.y }]),
  );
}
