/** @type {import("dependency-cruiser").IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-cross-feature-internals",
      comment:
        "A feature uses another feature only through its entry points: auth session and hooks, the realtime hook and status, the presence components, and the history panel and events hook.",
      severity: "error",
      from: { path: "^src/features/([^/]+)/" },
      to: {
        path: "^src/features/([^/]+)/",
        pathNot: [
          "^src/features/$1/",
          "^src/features/auth/(session|useUser)\\.ts$",
          "^src/features/realtime/(useBoardRealtime\\.ts|ConnectionStatus\\.tsx)$",
          "^src/features/presence/(camera\\.ts|PeopleList\\.tsx|PresenceOverlay\\.tsx)$",
          "^src/features/history/(HistoryPanel\\.tsx|useHistoryEvents\\.ts)$",
        ],
      },
    },
    {
      name: "ui-and-lib-stay-generic",
      severity: "error",
      from: { path: "^src/(ui|lib)/" },
      to: { path: "^src/(features|routes|app)/" },
    },
    {
      name: "features-do-not-import-routes-or-app",
      severity: "error",
      from: { path: "^src/features/" },
      to: { path: "^src/(routes|app)/" },
    },
    {
      name: "no-orphans",
      severity: "error",
      from: {
        orphan: true,
        pathNot: [
          "\\.d\\.ts$",
          "\\.test\\.tsx?$",
          "^src/test/",
          "^src/api/gen/",
          "\\.gen\\.ts$",
        ],
      },
      to: {},
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "^src/api/gen/" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
  },
};
