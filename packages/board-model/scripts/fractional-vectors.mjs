// Writes testdata/fractional-index.json from the pinned fractional-indexing package.
// The TS package and the Rust port in services/sync both test against this file,
// so both sides produce the same keys. Run: pnpm --filter @mirro/board-model vectors
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { generateKeyBetween } from "fractional-indexing";

const output = fileURLToPath(
  new URL("../../../testdata/fractional-index.json", import.meta.url),
);

// A fixed seed keeps the file identical on every run.
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cases = [];
const seen = new Set();
function record(a, b) {
  const tag = `${a}|${b}`;
  const key = generateKeyBetween(a, b);
  if (!seen.has(tag)) {
    seen.add(tag);
    cases.push({ a, b, key });
  }
  return key;
}

const fixed = [
  [null, null],
  [null, "a0"],
  [null, "a1"],
  [null, "Zz"],
  [null, "a0V"],
  [null, "A000000000000000000000000001"],
  ["a0", null],
  ["a1", null],
  ["az", null],
  ["Zz", null],
  ["a0V", null],
  ["b125", null],
  ["zzzzzzzzzzzzzzzzzzzzzzzzzzy", null],
  ["a0", "a1"],
  ["a1", "a2"],
  ["a0V", "a1"],
  ["Zz", "a0"],
  ["Zz", "a1"],
  ["a0", "a0V"],
  ["b125", "b129"],
  ["a0", "a0G"],
  ["a0G", "a0V"],
  ["a1", "b00"],
  ["Zy", "Zz"],
];
for (const [a, b] of fixed) record(a, b);

let key = null;
for (let i = 0; i < 120; i++) key = record(key, null);
key = null;
for (let i = 0; i < 120; i++) key = record(null, key);

const random = mulberry32(20261221);
const keys = [record(null, null)];
for (let i = 0; i < 300; i++) {
  const index = Math.floor(random() * (keys.length + 1));
  const a = index === 0 ? null : keys[index - 1];
  const b = index === keys.length ? null : keys[index];
  keys.splice(index, 0, record(a, b));
}

const errors = [
  { a: "a0", b: "a0" },
  { a: "a00", b: null },
  { a: null, b: "a00" },
  { a: "", b: null },
  { a: "A00000000000000000000000000", b: null },
  { a: null, b: "A00000000000000000000000000" },
];
for (const { a, b } of errors) {
  let threw = false;
  try {
    generateKeyBetween(a, b);
  } catch {
    threw = true;
  }
  if (!threw) throw new Error(`generateKeyBetween(${a}, ${b}) did not throw`);
}

const data = {
  source:
    "fractional-indexing 4.0.0 generateKeyBetween with the default base-62 digits",
  generator: "packages/board-model/scripts/fractional-vectors.mjs",
  cases,
  errors,
};
writeFileSync(output, `${JSON.stringify(data, null, 2)}\n`);
console.log(
  `Wrote ${cases.length} cases and ${errors.length} error cases to testdata/fractional-index.json`,
);
