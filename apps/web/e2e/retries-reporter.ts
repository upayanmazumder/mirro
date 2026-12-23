import { appendFileSync } from "node:fs";
import type { Reporter, Suite } from "@playwright/test/reporter";

/**
 * Prints the tests that passed only on a retry, so a flaky spec cannot hide behind the single CI retry.
 * It also writes the count to the job summary. It runs in each shard and again when the blob reports merge.
 */
export default class RetriesReporter implements Reporter {
  private suite: Suite | undefined;

  onBegin(_config: unknown, suite: Suite): void {
    this.suite = suite;
  }

  onEnd(): void {
    const flaky = (this.suite?.allTests() ?? []).filter(
      (test) => test.outcome() === "flaky",
    );
    const lines = [`Retried tests: ${flaky.length}`];
    for (const test of flaky)
      lines.push(`  ${test.titlePath().slice(2).join(" > ")}`);
    console.log(lines.join("\n"));
    if (flaky.length > 0)
      console.log(
        `::warning title=Retried e2e tests::${flaky.length} test(s) passed only on a retry`,
      );
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary !== undefined)
      appendFileSync(summary, `${lines.join("\n")}\n\n`);
  }
}
