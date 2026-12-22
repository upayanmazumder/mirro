import { bounds, type Rect } from "@mirro/board-model";
import { describe, expect, it } from "vitest";
import {
  addFrames,
  createSampleDoc,
  groupedArrangement,
  moveNote,
  notePlaces,
  NOTE_COUNT,
  placeBetween,
  removeFrames,
  sampleObjects,
  sampleSize,
  scatteredArrangement,
  type SampleLayout,
} from "./sampleBoard";

const LAYOUTS: SampleLayout[] = ["wide", "narrow"];

function inside(inner: Rect, outer: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

describe.each(LAYOUTS)("the %s sample board", (layout) => {
  it("keeps every scattered note on the board", () => {
    const board = { x: 0, y: 0, ...sampleSize(layout) };
    const notes = sampleObjects(createSampleDoc(layout));
    expect(notes).toHaveLength(NOTE_COUNT);
    for (const note of notes) expect(inside(bounds(note), board)).toBe(true);
  });

  it("groups each note into its frame without overlaps, and mixes them up again", () => {
    const doc = createSampleDoc(layout);
    const target = groupedArrangement(layout);
    addFrames(doc, target.frames);
    placeBetween(doc, notePlaces(doc), target.notes, 1);

    const objects = sampleObjects(doc);
    const frames = objects.filter((object) => object.type === "frame");
    const notes = objects.filter((object) => object.type === "sticky");
    // Frames paint first, so the notes stay on top.
    expect(objects.slice(0, 3).map((object) => object.type)).toEqual([
      "frame",
      "frame",
      "frame",
    ]);
    for (const frame of frames) {
      const members = notes.filter((note) => inside(bounds(note), frame));
      expect(members).toHaveLength(3);
    }
    for (const [index, a] of notes.entries())
      for (const b of notes.slice(index + 1))
        expect(overlaps(bounds(a), bounds(b))).toBe(false);

    placeBetween(doc, notePlaces(doc), scatteredArrangement(layout).notes, 1);
    removeFrames(doc);
    expect(notePlaces(doc)).toEqual(scatteredArrangement(layout).notes);
    expect(sampleObjects(doc)).toHaveLength(NOTE_COUNT);
  });

  it("stops a moved note at the edge of the board", () => {
    const doc = createSampleDoc(layout);
    const { w, h } = sampleSize(layout);
    moveNote(doc, layout, "n1", { x: -50, y: h + 50 });
    const note = sampleObjects(doc).find((object) => object.id === "n1");
    expect(note?.x).toBe(0);
    expect((note?.y ?? 0) + (note?.h ?? 0)).toBe(h);
    moveNote(doc, layout, "n1", { x: w, y: -1 });
    const moved = sampleObjects(doc).find((object) => object.id === "n1");
    expect((moved?.x ?? 0) + (moved?.w ?? 0)).toBe(w);
    expect(moved?.y).toBe(0);
  });
});
