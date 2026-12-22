import { createObject } from "@mirro/board-model";
import { describe, expect, it } from "vitest";
import { DUPLICATE_OFFSET } from "./commands";
import { freeSpot } from "./free-spot";
import { createCanvasSession } from "./session";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";
const WANT = { x: 100, y: 200, w: 200, h: 200 };

function board() {
  const { doc, scene } = createCanvasSession("board-1");
  scene.connect();
  const add = (type: "sticky" | "frame", x: number, y: number) =>
    createObject(doc, { type, x, y, w: 200, h: 200 }, { createdBy: USER });
  return { scene, add };
}

describe("freeSpot", () => {
  it("keeps the spot when nothing sits there", () => {
    const { scene, add } = board();
    add("sticky", 600, 600);
    expect(freeSpot(scene, WANT)).toEqual(WANT);
  });

  it("steps by the duplicate offset past each note on the spot", () => {
    const { scene, add } = board();
    add("sticky", WANT.x, WANT.y);
    add("sticky", WANT.x + DUPLICATE_OFFSET, WANT.y + DUPLICATE_OFFSET);
    expect(freeSpot(scene, WANT)).toEqual({
      ...WANT,
      x: WANT.x + DUPLICATE_OFFSET * 2,
      y: WANT.y + DUPLICATE_OFFSET * 2,
    });
  });

  it("does not count a frame that holds the spot", () => {
    const { scene, add } = board();
    add("frame", WANT.x, WANT.y);
    expect(freeSpot(scene, WANT)).toEqual(WANT);
  });

  it("stops after a fixed number of steps on a full diagonal", () => {
    const { scene, add } = board();
    for (let step = 0; step < 80; step += 1)
      add(
        "sticky",
        WANT.x + step * DUPLICATE_OFFSET,
        WANT.y + step * DUPLICATE_OFFSET,
      );
    const spot = freeSpot(scene, WANT);
    expect(spot.x).toBe(WANT.x + 50 * DUPLICATE_OFFSET);
    expect(spot.y).toBe(WANT.y + 50 * DUPLICATE_OFFSET);
  });
});
