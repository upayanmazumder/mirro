import { createEnv } from "@t3-oss/env-core";
import * as z from "zod/mini";

/** The build-time variables the app reads. Public values need the `VITE_` prefix. */
export const env = createEnv({
  clientPrefix: "VITE_",
  client: {},
  shared: { MODE: z.string() },
  runtimeEnv: import.meta.env,
  emptyStringAsUndefined: true,
});
