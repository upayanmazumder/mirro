// Fails when the entry chunk grows past its budget, so a heavy import in the app shell shows up in CI.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

/** Gzip bytes. The entry was 154 KB when this budget was set. */
const BUDGET_BYTES = 164_000;

const dir = new URL("../dist/assets/", import.meta.url);
const entries = readdirSync(dir).filter((name) => /^index-.+\.js$/.test(name));
if (entries.length !== 1) {
  console.error(
    `Expected one entry chunk in dist/assets, found ${entries.length}. Run vite build first.`,
  );
  process.exit(1);
}
const size = gzipSync(readFileSync(new URL(entries[0], dir))).length;
const kb = (bytes) => `${(bytes / 1000).toFixed(1)} KB`;
console.log(
  `Entry chunk ${entries[0]}: ${kb(size)} gzip, budget ${kb(BUDGET_BYTES)}.`,
);
if (size > BUDGET_BYTES) {
  console.error(
    "The entry chunk is over budget. Load the heavy module with React.lazy or a dynamic import.",
  );
  process.exit(1);
}
