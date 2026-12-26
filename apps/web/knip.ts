import type { KnipConfig } from "knip";

const config: KnipConfig = {
  entry: ["src/main.tsx", "src/sw.ts", "src/routes/**/*.tsx"],
  project: ["src/**/*.{ts,tsx,css}", "*.ts"],
  ignore: ["src/api/gen/**", "src/api/*.gen.ts"],
  compilers: {
    // Tailwind loads its packages from CSS, so knip follows @import and @plugin lines as imports.
    css: (text: string) =>
      [...text.matchAll(/@(?:import|plugin)\s+["']([^"']+)["']/g)]
        .map(([, name]) => `import "${name}";`)
        .join("\n"),
  },
};

export default config;
