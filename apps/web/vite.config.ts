/// <reference types="vitest/config" />
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiProxy = {
  "/api": process.env.VITE_API_PROXY ?? "http://localhost:8080",
};

export default defineConfig(({ isPreview }) => ({
  // Preview only serves the built files, so it skips the plugins that generate or transform sources.
  plugins: isPreview
    ? []
    : [
        tanstackRouter({ target: "react", autoCodeSplitting: true }),
        react(),
        babel({ presets: [reactCompilerPreset()] }),
        tailwindcss(),
      ],
  server: { port: 5173, strictPort: true, proxy: apiProxy },
  preview: { port: 5173, strictPort: true, proxy: apiProxy },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    restoreMocks: true,
    coverage: {
      include: ["src/**"],
      exclude: ["src/api/gen/**", "src/**/*.gen.ts", "src/routeTree.gen.ts"],
    },
  },
}));
