import { describe, expect, it } from "vitest";
import { CURSOR_COLORS } from "../../../lib/cursorColors";
import {
  frameAt,
  LOOP_SECONDS,
  PEOPLE,
  SCENE_H,
  SCENE_W,
  STILL_SECONDS,
} from "./script";

const STEP = 0.02;
/** The fastest honest move is a few units per frame. A bigger jump is a seam between two tracks. */
const MAX_JUMP = 14;

describe("the Work together script", () => {
  it("moves every cursor and the dragged note without a jump, also across the loop", () => {
    let previous = frameAt(0);
    for (let t = STEP; t <= LOOP_SECONDS + 1; t += STEP) {
      const next = frameAt(t);
      for (const { id } of PEOPLE) {
        const jump = Math.hypot(
          next.cursors[id].x - previous.cursors[id].x,
          next.cursors[id].y - previous.cursors[id].y,
        );
        expect(jump, `${id} at ${t.toFixed(2)} s`).toBeLessThan(MAX_JUMP);
      }
      const ship = Math.hypot(
        next.ship.x - previous.ship.x,
        next.ship.y - previous.ship.y,
      );
      expect(ship, `ship note at ${t.toFixed(2)} s`).toBeLessThan(MAX_JUMP);
      previous = next;
    }
  });

  it("keeps each cursor and its name tag on the board", () => {
    for (let t = 0; t < LOOP_SECONDS; t += STEP) {
      for (const { x, y } of Object.values(frameAt(t).cursors)) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(SCENE_W - 110);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(SCENE_H - 36);
      }
    }
  });

  it("uses the product's cursor colors, one for each person", () => {
    const colors = PEOPLE.map((person) => person.color);
    expect(new Set(colors).size).toBe(PEOPLE.length);
    for (const color of colors) expect(CURSOR_COLORS).toContain(color);
  });

  it("shows every person mid-action in the still frame", () => {
    const still = frameAt(STILL_SECONDS);
    expect(still.ship.lift).toBeGreaterThan(0.9);
    expect(still.ship.x).toBeGreaterThan(36);
    expect(still.ship.x).toBeLessThan(444);
    expect(still.phones.text.length).toBeGreaterThan(0);
    expect(still.phones.text.length).toBeLessThan("Test on phones".length);
    expect(still.arrow.progress).toBeGreaterThan(0);
    expect(still.arrow.progress).toBeLessThan(1);
    expect(Object.keys(still.rings).sort()).toEqual(["demo", "phones", "ship"]);
  });
});
