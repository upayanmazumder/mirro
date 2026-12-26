/**
 * The script of the "Work together" scene. Four people use one small board.
 * Everything is a pure function of the time in seconds, so any frame can be drawn alone,
 * and the still frame for reduced motion is one call.
 * Positions are in scene units. The board is `SCENE_W` by `SCENE_H`, and CSS scales the units to pixels.
 */
import { CURSOR_COLORS } from "../../../lib/cursorColors";

export const SCENE_W = 640;
export const SCENE_H = 480;
/** The loop. Every track is back at its first pose at this time. */
export const LOOP_SECONDS = 16;
/** A time when every person is in the middle of what they do. */
export const STILL_SECONDS = 3.1;

export type PersonId = "priya" | "kofi" | "mei" | "sam";

export type Person = { id: PersonId; name: string; color: string };

const [, orange, , green, , blue, purple] = CURSOR_COLORS;

export const PEOPLE: readonly Person[] = [
  { id: "priya", name: "Priya", color: purple },
  { id: "kofi", name: "Kofi", color: green },
  { id: "mei", name: "Mei", color: blue },
  { id: "sam", name: "Sam", color: orange },
];

const color = (id: PersonId): string =>
  PEOPLE.find((person) => person.id === id)?.color ?? "";

type NoteId = "ship" | "login" | "pricing" | "phones" | "demo" | "release";

export type Note = {
  id: NoteId;
  text: string;
  fill: "butter" | "tomato" | "mint" | "sky" | "lilac" | "sand";
  x: number;
  y: number;
  rot: number;
};

/** Where each note rests. The "ship" note and the "phones" note move or appear during the loop. */
export const NOTES: readonly Note[] = [
  { id: "release", text: "Release notes", fill: "mint", x: 444, y: 70, rot: 1 },
  { id: "login", text: "Fix login bug", fill: "tomato", x: 206, y: 92, rot: 2 },
  { id: "pricing", text: "Pricing page", fill: "sky", x: 36, y: 236, rot: 1.5 },
  { id: "demo", text: "Demo Monday", fill: "sand", x: 440, y: 300, rot: -1.5 },
  {
    id: "phones",
    text: "Test on phones",
    fill: "lilac",
    x: 238,
    y: 320,
    rot: -1.5,
  },
  { id: "ship", text: "Ship Friday", fill: "butter", x: 36, y: 64, rot: -2 },
];

export const FRAME = { x: 392, y: 40, w: 224, h: 226, label: "Launch" };

/** The note that Priya drags into the frame, and where it lands. */
const SHIP_FROM = { x: 36, y: 64, rot: -2 };
const SHIP_TO = { x: 444, y: 168, rot: 0 };
const SHIP_ARC = { x: 230, y: 14 };
const GRAB = { x: 80, y: 70 };

const TYPED_TEXT = "Test on phones";
const TYPE_START = 2.2;
const TYPE_STEP = 0.09;
const ERASE_START = 11;
const ERASE_STEP = 0.04;

/** The arrow Mei draws from "Fix login bug" down to "Test on phones". It wobbles like a hand. */
const ARROW_POINTS: readonly Point[] = Array.from(
  { length: 15 },
  (_, index) => {
    const u = index / 14;
    return {
      x: 266 + 34 * u + 8 * Math.sin(u * Math.PI * 2.4),
      y: 186 + 126 * u + 2 * Math.sin(u * 9),
    };
  },
);
const ARROW_END = ARROW_POINTS[ARROW_POINTS.length - 1] ?? { x: 0, y: 0 };
const ARROW_HEAD: readonly Point[] = [
  { x: ARROW_END.x - 14, y: ARROW_END.y - 17 },
  ARROW_END,
  { x: ARROW_END.x + 12, y: ARROW_END.y - 18 },
];

export const ARROW_PATH = pathOf(ARROW_POINTS);
export const ARROW_HEAD_PATH = pathOf(ARROW_HEAD);

type Point = { x: number; y: number };

function pathOf(points: readonly Point[]): string {
  return points
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`,
    )
    .join(" ");
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const ease = (u: number): number => {
  const v = clamp01(u);
  return v * v * (3 - 2 * v);
};
const mix = (a: number, b: number, u: number): number => a + (b - a) * u;
const between = (t: number, from: number, to: number): number =>
  ease((t - from) / (to - from));

/** The point at a fraction of a polyline's length. */
function along(points: readonly Point[], fraction: number): Point {
  const last = points[points.length - 1] ?? { x: 0, y: 0 };
  const steps = points.slice(1).map((to, index) => {
    const from = points[index] ?? to;
    return { from, to, length: Math.hypot(to.x - from.x, to.y - from.y) };
  });
  let remaining =
    clamp01(fraction) * steps.reduce((sum, step) => sum + step.length, 0);
  for (const { from, to, length } of steps) {
    if (remaining <= length) {
      const u = length === 0 ? 0 : remaining / length;
      return { x: mix(from.x, to.x, u), y: mix(from.y, to.y, u) };
    }
    remaining -= length;
  }
  return last;
}

type Stop = { t: number; x: number; y: number };

/** Eases between stops. Two stops with the same position are a pause. */
function through(stops: readonly Stop[], t: number): Point {
  const first = stops[0];
  if (!first || t <= first.t) return { x: first?.x ?? 0, y: first?.y ?? 0 };
  for (let index = 1; index < stops.length; index += 1) {
    const to = stops[index];
    const from = stops[index - 1];
    if (to && from && t <= to.t) {
      const u = ease((t - from.t) / (to.t - from.t));
      return { x: mix(from.x, to.x, u), y: mix(from.y, to.y, u) };
    }
  }
  const last = stops[stops.length - 1];
  return { x: last?.x ?? 0, y: last?.y ?? 0 };
}

/** A point on the quadratic curve Priya drags along. */
function arc(u: number): Point {
  const a = SHIP_FROM;
  const b = SHIP_ARC;
  const c = SHIP_TO;
  const v = 1 - u;
  return {
    x: v * v * a.x + 2 * v * u * b.x + u * u * c.x,
    y: v * v * a.y + 2 * v * u * b.y + u * u * c.y,
  };
}

const PRIYA_REST = { x: 520, y: 428 };
const PRIYA_DROP = { x: SHIP_TO.x + GRAB.x, y: SHIP_TO.y + GRAB.y };
const PRIYA_PICK = { x: SHIP_FROM.x + GRAB.x, y: SHIP_FROM.y + GRAB.y };

/** Where the dragged note is on its way from its first place to the frame, 0 to 1. */
function shipProgress(t: number): number {
  return t < 8 ? between(t, 1.7, 4.1) : 1 - between(t, 12.2, 14.2);
}

function priya(t: number): Point {
  const progress = shipProgress(t);
  if (t >= 1.7 && t <= 14.2 && progress > 0 && progress < 1) {
    const at = arc(progress);
    return { x: at.x + GRAB.x, y: at.y + GRAB.y };
  }
  return through(
    [
      { t: 0, ...PRIYA_REST },
      { t: 1.4, ...PRIYA_PICK },
      { t: 1.7, ...PRIYA_PICK },
      { t: 4.1, ...PRIYA_DROP },
      { t: 5.6, x: 520, y: 250 },
      { t: 10.4, x: 510, y: 236 },
      { t: 12.0, ...PRIYA_DROP },
      { t: 12.2, ...PRIYA_DROP },
      { t: 14.2, ...PRIYA_PICK },
      { t: 16, ...PRIYA_REST },
    ],
    t,
  );
}

function kofi(t: number): Point {
  return through(
    [
      { t: 0, x: 380, y: 262 },
      { t: 1.6, x: 322, y: 384 },
      { t: 4.2, x: 330, y: 392 },
      { t: 6.4, x: 420, y: 436 },
      { t: 10.2, x: 400, y: 430 },
      { t: 11, x: 332, y: 390 },
      { t: 12.2, x: 334, y: 390 },
      { t: 14.6, x: 380, y: 262 },
      { t: 16, x: 380, y: 262 },
    ],
    t,
  );
}

/** Mei draws between 2.2 s and 4.4 s. */
const DRAW_START = 2.2;
const DRAW_END = 4.4;

function mei(t: number): Point {
  if (t > DRAW_START && t < DRAW_END) {
    return along(ARROW_POINTS, (t - DRAW_START) / (DRAW_END - DRAW_START));
  }
  return through(
    [
      { t: 0, x: 130, y: 420 },
      { t: 1.8, x: 266, y: 186 },
      { t: DRAW_START, x: 266, y: 186 },
      { t: DRAW_END, ...ARROW_END },
      { t: 6.6, x: 350, y: 238 },
      { t: 11.4, x: 340, y: 226 },
      { t: 15.4, x: 130, y: 420 },
      { t: 16, x: 130, y: 420 },
    ],
    t,
  );
}

function sam(t: number): Point {
  return through(
    [
      { t: 0, x: 380, y: 436 },
      { t: 1.5, x: 500, y: 372 },
      { t: 4.6, x: 508, y: 380 },
      { t: 7.2, x: 92, y: 292 },
      { t: 9.6, x: 100, y: 300 },
      { t: 11.6, x: 170, y: 214 },
      { t: 13.5, x: 496, y: 376 },
      { t: 15, x: 502, y: 382 },
      { t: 16, x: 380, y: 436 },
    ],
    t,
  );
}

const TRACKS: Record<PersonId, (t: number) => Point> = {
  priya,
  kofi,
  mei,
  sam,
};

/** A hand is never quite still, so each cursor drifts a little. */
function drift(t: number, seed: number): Point {
  return {
    x: 2.2 * Math.sin(t * 1.9 + seed) + 1.2 * Math.sin(t * 4.1 + seed * 2),
    y: 2.2 * Math.cos(t * 1.6 + seed * 3),
  };
}

export type SceneFrame = {
  cursors: Record<PersonId, Point>;
  ship: { x: number; y: number; rot: number; lift: number };
  /** 0 to 1: how much of "Test on phones" shows as a note. */
  phones: { show: number; text: string; focused: boolean };
  arrow: { progress: number; opacity: number };
  /** The color of the ring around each note someone has selected. */
  rings: Partial<Record<NoteId, string>>;
};

function typedLength(t: number): number {
  const full = TYPED_TEXT.length;
  if (t < TYPE_START) return 0;
  if (t < ERASE_START)
    return Math.min(full, Math.floor((t - TYPE_START) / TYPE_STEP));
  return Math.max(0, full - Math.floor((t - ERASE_START) / ERASE_STEP));
}

export function frameAt(seconds: number): SceneFrame {
  const t = ((seconds % LOOP_SECONDS) + LOOP_SECONDS) % LOOP_SECONDS;
  const cursors = {} as Record<PersonId, Point>;
  PEOPLE.forEach((person, index) => {
    const at = TRACKS[person.id](t);
    const wobble = drift(t, index * 1.7);
    cursors[person.id] = { x: at.x + wobble.x, y: at.y + wobble.y };
  });

  const progress = shipProgress(t);
  const at = arc(progress);
  const lift = Math.max(
    between(t, 1.5, 1.8) - between(t, 4.1, 4.4),
    between(t, 12.0, 12.3) - between(t, 14.2, 14.5),
  );
  const rings: SceneFrame["rings"] = {};
  if (lift > 0.05) rings.ship = color("priya");

  const phonesShow = Math.min(between(t, 1.8, 2.0), 1 - between(t, 12.0, 12.3));
  const focused = t >= 2.0 && t < 12.0;
  if (focused) rings.phones = color("kofi");

  if ((t >= 1.8 && t < 4.6) || (t >= 13.7 && t < 15)) rings.demo = color("sam");
  if (t >= 7.4 && t < 9.6) rings.pricing = color("sam");

  return {
    cursors,
    ship: {
      x: at.x,
      y: at.y,
      rot: mix(SHIP_FROM.rot, SHIP_TO.rot, progress),
      lift,
    },
    phones: {
      show: phonesShow,
      text: TYPED_TEXT.slice(0, typedLength(t)),
      focused,
    },
    arrow: {
      progress: clamp01((t - DRAW_START) / (DRAW_END - DRAW_START)),
      opacity: 1 - between(t, 11.2, 11.9),
    },
    rings,
  };
}
