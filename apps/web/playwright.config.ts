import { defineConfig, devices } from "@playwright/test";
import { env } from "./env.node.ts";

/**
 * The suite runs against `make stack` with MIRRO_LLM_PROVIDER=fixture and MIRRO_ACCESS_TOKEN_TTL=5s.
 * The web container serves the app on port 5173 and proxies /api to the API.
 * Every spec makes its own accounts and boards, so `--shard=k/N` can split the files across fresh stacks.
 */
/**
 * The stack has a VAPID key, so the app offers to turn on device notifications 3 s after a signed-in page loads, unless notifications are blocked.
 * Headless Chromium reports them as blocked, but a headed run or a granted permission would show a toast that covers controls.
 * So every context starts inside the offer's quiet period. The offer's own spec starts from empty storage.
 */
const QUIET_PUSH_OFFER = {
  cookies: [],
  origins: [
    {
      origin: new URL(env.E2E_BASE_URL).origin,
      localStorage: [
        { name: "mirro.push-offer-dismissed-at", value: String(Date.now()) },
      ],
    },
  ],
};

export default defineConfig({
  testDir: "e2e",
  // Specs open many browser contexts on one stack, so they run one at a time.
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: env.CI ? 1 : 0,
  // CI runs one shard per job. Each shard writes a blob report, and a later job merges them into one HTML report.
  // The retries reporter lists every test that passed only on a retry.
  reporter: env.CI
    ? [["blob"], ["list"], ["./e2e/retries-reporter.ts"]]
    : [["list"]],
  use: {
    baseURL: env.E2E_BASE_URL,
    trace: "retain-on-failure",
    storageState: QUIET_PUSH_OFFER,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
