/// <reference types="vitest/config" />
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { type ManifestOptions, VitePWA } from "vite-plugin-pwa";
import { env } from "./env.node.ts";
import pkg from "./package.json" with { type: "json" };

// Browsers ignore "version", but it records which release the installed app came from.
// ManifestOptions has no such member, so the type adds it.
const manifest = {
  name: "Mirro",
  short_name: "Mirro",
  description: "A shared whiteboard with Mo, your AI helper.",
  version: pkg.version,
  theme_color: "#F6F3EC",
  background_color: "#F6F3EC",
  display: "standalone",
  start_url: "/",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    {
      src: "/icon-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ],
} satisfies Partial<ManifestOptions> & { version: string };

const apiProxy = {
  "/api": env.VITE_API_PROXY,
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
        VitePWA({
          // The app registers the worker itself and offers each new version with a Reload button,
          // because a waiting worker never took over while a tab stayed open.
          registerType: "prompt",
          injectRegister: false,
          manifest,
          strategies: "injectManifest",
          srcDir: "src",
          filename: "sw.ts",
          injectManifest: {
            globPatterns: [
              "**/*.{js,css,html,woff2,svg,png,ico,jpg,webp,avif}",
            ],
            // The share images are for crawlers.
            globIgnores: ["og-image.*"],
          },
        }),
      ],
  server: { port: 5173, strictPort: true, proxy: apiProxy },
  preview: { port: 5173, strictPort: true, proxy: apiProxy },
  test: {
    environment: "jsdom",
    // Playwright runs the e2e specs against the stack, not Vitest.
    exclude: ["e2e/**", "node_modules/**", "dist/**"],
    setupFiles: ["src/test/setup.ts"],
    restoreMocks: true,
    coverage: {
      include: ["src/**"],
      exclude: ["src/api/gen/**", "src/**/*.gen.ts", "src/routeTree.gen.ts"],
    },
  },
}));
