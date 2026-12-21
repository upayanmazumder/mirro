import { defineConfig, devices } from "@playwright/test";

/**
 * The suite runs against `make stack` with MIRRO_LLM_PROVIDER=fixture and MIRRO_ACCESS_TOKEN_TTL=5s.
 * The web container serves the app on port 5173 and proxies /api to the API.
 */
export default defineConfig({
  testDir: "e2e",
  // Specs open many browser contexts on one stack, so they run one at a time.
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
