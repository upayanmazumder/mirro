/// <reference lib="webworker" />
// Mirro's service worker. vite-plugin-pwa builds it with injectManifest and fills in the precache list.
import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { clientsClaim } from "workbox-core";
import { ExpirationPlugin } from "workbox-expiration";
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";

declare const self: ServiceWorkerGlobalScope;

/** The payload that the API sends with a push. Every field is optional, so an old payload still shows. */
interface PushPayload {
  title?: string;
  body?: string;
  /** A same-origin path, such as /b/<id>, that a click on the notification opens. */
  url?: string;
  /** Notifications with the same tag replace each other, so one board shows one notification. */
  tag?: string;
}

const ICON = "/icon-192.png";
const DAY_S = 24 * 60 * 60;

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// The first worker controls open tabs at once, so push and offline work without a reload.
clientsClaim();

const isApi = (url: URL) => url.pathname.startsWith("/api/");

// Every route in the app renders from index.html. API navigations, such as OAuth redirects, reach the network.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api\//],
  }),
);

// Images and fonts change only with their file names. API responses are never cached,
// because they hold the data of the person who is signed in.
registerRoute(
  ({ request, url }) =>
    url.origin === self.location.origin &&
    !isApi(url) &&
    (request.destination === "image" || request.destination === "font"),
  new CacheFirst({
    cacheName: "mirro-static",
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 30 * DAY_S }),
    ],
  }),
);

// The update toast in src/app/updates.ts sends this message when the person presses Reload.
self.addEventListener("message", (event) => {
  const data: unknown = event.data;
  if (
    typeof data === "object" &&
    data !== null &&
    "type" in data &&
    data.type === "SKIP_WAITING"
  )
    void self.skipWaiting();
});

function readPush(event: PushEvent): PushPayload {
  try {
    const payload: unknown = event.data?.json();
    return typeof payload === "object" && payload !== null ? payload : {};
  } catch {
    // A payload that is not JSON still shows as a plain notification.
    return { body: event.data?.text() };
  }
}

self.addEventListener("push", (event) => {
  const payload = readPush(event);
  event.waitUntil(
    self.registration.showNotification(payload.title ?? "Mirro", {
      body: payload.body ?? "",
      tag: payload.tag,
      icon: ICON,
      badge: ICON,
      data: { url: payload.url ?? "/" },
    }),
  );
});

/** The notification's path on this origin. A link to another origin opens the home page instead. */
function targetOf(notification: Notification): URL {
  const data: unknown = notification.data;
  const path =
    typeof data === "object" &&
    data !== null &&
    "url" in data &&
    typeof data.url === "string"
      ? data.url
      : "/";
  const target = new URL(path, self.location.origin);
  return target.origin === self.location.origin
    ? target
    : new URL("/", self.location.origin);
}

async function openTarget(target: URL): Promise<void> {
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const open = windows.find(
    (client) => new URL(client.url).origin === self.location.origin,
  );
  if (open === undefined) {
    await self.clients.openWindow(target.href);
    return;
  }
  const focused = await open.focus();
  // A tab that this worker does not control cannot be navigated, so the target opens in a new window.
  await focused
    .navigate(target.href)
    .catch(() => self.clients.openWindow(target.href));
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openTarget(targetOf(event.notification)));
});
