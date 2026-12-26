import {
  getPushConfig,
  subscribePush,
  unsubscribePush,
  type PushConfig,
  type PushSubscriptionInput,
} from "../../api/gen";

/**
 * Where push stands on this device.
 * `unsupported`: the browser has no Web Push, such as Safari outside an installed app on iPhone.
 * `unavailable`: the server has no VAPID key. `blocked`: the person denied notifications.
 */
export type DevicePushState =
  "unsupported" | "unavailable" | "blocked" | "on" | "off";

export type DevicePushDeps = {
  supported: () => boolean;
  permission: () => NotificationPermission;
  requestPermission: () => Promise<NotificationPermission>;
  registration: () => Promise<ServiceWorkerRegistration>;
  config: () => Promise<PushConfig>;
  save: (subscription: PushSubscriptionInput) => Promise<unknown>;
  remove: (endpoint: string) => Promise<unknown>;
};

const READY_MS = 10_000;

const browserPushDeps: DevicePushDeps = {
  supported: () =>
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window,
  permission: () => Notification.permission,
  requestPermission: () => Notification.requestPermission(),
  registration: () =>
    // The worker can be missing, such as in development, and then ready never settles.
    Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("The service worker is not running.")),
          READY_MS,
        ),
      ),
    ]),
  config: async () => (await getPushConfig({ throwOnError: true })).data,
  save: (body) => subscribePush({ body, throwOnError: true }),
  remove: (endpoint) =>
    unsubscribePush({ body: { endpoint }, throwOnError: true }),
};

/** Turns the base64url key from the API into the bytes that PushManager.subscribe expects. */
export function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options.applicationServerKey;
  if (current === null) return false;
  const bytes = new Uint8Array(current);
  return (
    bytes.length === key.length && bytes.every((value, i) => value === key[i])
  );
}

function toInput(subscription: PushSubscription): PushSubscriptionInput {
  const json = subscription.toJSON();
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
  };
}

/**
 * Reads the state and, when push is on, saves the subscription again.
 * The save moves a subscription that another account made on this browser to the person signed in now.
 */
export async function readDevicePush(
  deps: DevicePushDeps = browserPushDeps,
): Promise<DevicePushState> {
  if (!deps.supported()) return "unsupported";
  const config = await deps.config();
  if (!config.enabled || config.public_key === null) return "unavailable";
  if (deps.permission() === "denied") return "blocked";
  const registration = await deps.registration();
  const subscription = await registration.pushManager.getSubscription();
  if (subscription === null || deps.permission() !== "granted") return "off";
  if (!sameKey(subscription, decodeKey(config.public_key))) {
    // The server key changed, so pushes signed with the new key fail on the old subscription.
    await subscription.unsubscribe();
    return "off";
  }
  await deps.save(toInput(subscription));
  return "on";
}

export async function enableDevicePush(
  deps: DevicePushDeps = browserPushDeps,
): Promise<DevicePushState> {
  if (!deps.supported()) return "unsupported";
  // Safari and the iPhone home-screen app accept the request only inside the press that started it, so it must run before the first await.
  const answer = deps.requestPermission();
  const config = await deps.config();
  if (!config.enabled || config.public_key === null) return "unavailable";
  const permission = await answer;
  if (permission === "denied") return "blocked";
  if (permission !== "granted") return "off";
  const key = decodeKey(config.public_key);
  const registration = await deps.registration();
  const existing = await registration.pushManager.getSubscription();
  if (existing !== null && !sameKey(existing, key))
    await existing.unsubscribe();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  await deps.save(toInput(subscription));
  return "on";
}

export async function disableDevicePush(
  deps: DevicePushDeps = browserPushDeps,
): Promise<DevicePushState> {
  if (!deps.supported()) return "unsupported";
  const registration = await deps.registration();
  const subscription = await registration.pushManager.getSubscription();
  if (subscription !== null) {
    await deps.remove(subscription.endpoint);
    await subscription.unsubscribe();
  }
  return "off";
}
