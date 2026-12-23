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
        "A feature uses another feature only through its entry points: auth session, hooks, and account menu, the realtime hooks and status, the presence components, the history and comments panels and events hooks, the notification bell, the workspace queries, the palette provider, the canvas paint functions, and the canvas board thumbnail.",
      severity: "error",
      from: { path: "^src/features/([^/]+)/" },
      to: {
        path: "^src/features/([^/]+)/",
        pathNot: [
          "^src/features/$1/",
          "^src/features/auth/(session|useUser)\\.ts$",
          "^src/features/auth/AccountMenu\\.tsx$",
          "^src/features/realtime/(useBoardRealtime\\.ts|useNotificationEvents\\.ts|SaveStatus\\.tsx)$",
          "^src/features/presence/(camera\\.ts|PeopleList\\.tsx|PresenceOverlay\\.tsx)$",
          "^src/features/history/(HistoryPanel\\.tsx|useHistoryEvents\\.ts)$",
          "^src/features/comments/(CommentsPanel\\.tsx|CommentPins\\.tsx|useCommentEvents\\.ts)$",
          "^src/features/notifications/NotificationBell\\.tsx$",
          "^src/features/workspaces/queries\\.ts$",
          "^src/features/palette/PaletteProvider\\.tsx$",
          "^src/features/canvas/(draw\\.ts|export/(area|png)\\.ts)$",
          "^src/features/canvas/BoardThumbnail\\.tsx$",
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
          // vite-plugin-pwa builds the service worker from this file. The app registers it by URL.
          "^src/sw\\.ts$",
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
