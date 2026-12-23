import { createEnv } from "@t3-oss/env-core";
import * as z from "zod/mini";

/**
 * The variables the Node tooling reads: Vite, Playwright and the scripts.
 * Node loads this file without a build step, so importers spell out the `.ts` extension.
 */
export const env = createEnv({
  server: {
    VITE_API_PROXY: z._default(z.url(), "http://localhost:8080"),
    E2E_BASE_URL: z._default(z.url(), "http://localhost:5173"),
    MIRRO_DEMO_PASSWORD: z._default(z.string(), "mirro-demo-2026"),
    CI: z.optional(z.stringbool()),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
});
