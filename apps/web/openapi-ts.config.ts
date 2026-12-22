import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "../../api/.bundled/public.yaml",
  output: "src/api/gen",
  plugins: [
    "@hey-api/typescript",
    "@hey-api/client-fetch",
    { name: "@hey-api/sdk", validator: true },
    { name: "zod", compatibilityVersion: "mini" },
    "@tanstack/react-query",
  ],
});
