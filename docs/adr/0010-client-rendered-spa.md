# ADR 0010: Ship the web app as a client-rendered SPA on static Vercel

The web app is a static Vite single-page app with no server rendering.
Vercel serves only the static files. The browser calls the API and sync domains directly.
This keeps Vercel traffic small and keeps all dynamic work on the cluster.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0012](0012-access-refresh-token-model.md), [deployment](../guides/deployment.md), [capacity](../operations/capacity.md)

## Context

The main screen is a realtime canvas. All data is per user and behind auth.
The user chose Vercel for the web app. The Hobby plan pauses a project that exceeds its request or transfer allowance.
The evaluator may call `/api` on the live web URL.
The API and sync servers run on the cluster at `api-mirro.upayan.dev` and `sync-mirro.upayan.dev`.

## Decision

- Build the web app with Vite as static files. Use no SSR, no Vercel Functions, no image optimization, no ISR, and no analytics script.
- `index.html` holds static meta tags and an app-shell skeleton, so first paint needs no data.
- Each route has a loader that calls `ensureQueryData`, a pending component, an error component, and a not-found component.
- The canvas, export, and voice modules load lazily per route.
- The browser calls `https://api-mirro.upayan.dev` and `wss://sync-mirro.upayan.dev` directly. Both are same-site with `mirro.upayan.dev`.
- `vercel.json` keeps one `/api/:path*` rewrite to the API, only for evaluator calls against the live link.
- Hashed assets are immutable for one year. `index.html` and `sw.js` use `no-cache`. A PWA precache serves repeat visits.
- `ignoreCommand` skips builds for changes outside the web inputs.

## Consequences

- Vercel serves only static bytes. The cluster handles every dynamic request.
- No page content is indexable without JavaScript. Mirro is an app behind sign-in, so this does not matter.
- The first load downloads the JS bundle before data. The app shell and lazy routes reduce the wait.
- Vercel preview URLs are cross-site to the API. The refresh cookie does not flow there, so previews ask for sign-in after a reload.
- If Vercel usage nears the limit during evaluation, the README can give `https://api-mirro.upayan.dev` as the API base.

## Alternatives rejected

- **SSR with a meta-framework.** It needs Vercel Functions, which add cost and a second runtime for no gain on a canvas.
- **Proxy all API and WebSocket traffic through Vercel.** It spends the Hobby allowance on every request and adds a hop.
- **Serve the web app from the cluster.** The user chose Vercel. The cluster node also has little free memory.
