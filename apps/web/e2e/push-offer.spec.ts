import { expect, type Page } from "@playwright/test";
import { person, test } from "./support";

/** Empty storage, so this spec sees the offer that the config's quiet period hides in every other spec. */
const FRESH = { cookies: [], origins: [] };

/**
 * Headless Chromium differs from a desktop browser in two ways that matter here, so this stands in for both.
 * `Notification.permission` reads "denied" even after the context grants the permission, so it follows the Permissions API, which is right.
 * There is no push service to subscribe to, so the fake keeps its subscription in session storage, where it survives a reload as a real one does.
 * It makes real keys, because the API checks them.
 */
async function fakePushBrowser(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let permission: NotificationPermission = "default";
    void navigator.permissions
      .query({ name: "notifications" })
      .then((status) => {
        const follow = () => {
          permission = status.state === "prompt" ? "default" : status.state;
        };
        follow();
        status.onchange = follow;
      });
    Object.defineProperty(Notification, "permission", {
      get: () => permission,
    });
    const STORE = "mirro.e2e.push";
    interface Saved {
      endpoint: string;
      p256dh: string;
      auth: string;
      key: number[];
    }
    const base64Url = (bytes: Uint8Array) =>
      btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
    const read = (): Saved | null => {
      const raw = sessionStorage.getItem(STORE);
      return raw === null ? null : (JSON.parse(raw) as Saved);
    };
    const subscriptionOf = (saved: Saved) => ({
      endpoint: saved.endpoint,
      options: { applicationServerKey: new Uint8Array(saved.key).buffer },
      toJSON: () => ({
        endpoint: saved.endpoint,
        keys: { p256dh: saved.p256dh, auth: saved.auth },
      }),
      unsubscribe: () => {
        sessionStorage.removeItem(STORE);
        return Promise.resolve(true);
      },
    });
    const manager = PushManager.prototype as unknown as {
      getSubscription: () => Promise<unknown>;
      subscribe: (options: {
        applicationServerKey: ArrayBuffer | ArrayBufferView;
      }) => Promise<unknown>;
    };
    manager.getSubscription = () => {
      const saved = read();
      return Promise.resolve(saved === null ? null : subscriptionOf(saved));
    };
    manager.subscribe = async (options) => {
      const pair = await crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        true,
        ["deriveBits"],
      );
      const point = new Uint8Array(
        await crypto.subtle.exportKey("raw", pair.publicKey),
      );
      const saved: Saved = {
        endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`,
        p256dh: base64Url(point),
        auth: base64Url(crypto.getRandomValues(new Uint8Array(16))),
        key: [...new Uint8Array(options.applicationServerKey as ArrayBuffer)],
      };
      sessionStorage.setItem(STORE, JSON.stringify(saved));
      return subscriptionOf(saved);
    };
  });
}

test("a fresh signed-in person gets the offer, and Turn on flips the switch on the Notifications page", async ({
  browser,
}) => {
  const { context, page } = await person(browser, "Pia", {
    storageState: FRESH,
  });
  await context.grantPermissions(["notifications"]);
  await fakePushBrowser(page);
  await page.goto("/");

  const offer = page.getByText("Turn on notifications");
  await expect(offer).toBeVisible();
  await page.getByRole("button", { name: "Turn on", exact: true }).click();
  await expect(page.getByText("Notifications are on.")).toBeVisible();
  await expect(offer).toHaveCount(0);

  // The shared state shows on this page without a reload.
  await page
    .getByRole("button", { name: "Notifications", exact: true })
    .click();
  await page.getByRole("link", { name: "See all" }).click();
  const push = page.getByRole("switch", {
    name: "Show notifications on this device",
  });
  await expect(push).toBeChecked();

  // The quiet period keeps the offer away, and push stays on after a reload.
  await page.reload();
  await expect(push).toBeChecked();
  await expect(page.getByText("Turn on notifications")).toHaveCount(0);
});
