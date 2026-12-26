import { describe, expect, it, vi } from "vitest";
import type { PushConfig } from "../../api/gen";
import {
  decodeKey,
  disableDevicePush,
  enableDevicePush,
  readDevicePush,
  type DevicePushDeps,
} from "./devicePush";

// "AQID" is base64url for the bytes 1, 2, 3.
const KEY = "AQID";

function fakeSubscription(
  key: number[],
  endpoint = "https://fcm.googleapis.com/fcm/send/a",
) {
  return {
    endpoint,
    options: { applicationServerKey: new Uint8Array(key).buffer },
    toJSON: () => ({
      endpoint,
      keys: { p256dh: "device-key", auth: "device-secret" },
    }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
  };
}

type Setup = {
  enabled?: boolean;
  permission?: NotificationPermission;
  answer?: NotificationPermission;
  existing?: ReturnType<typeof fakeSubscription> | null;
};

function setup({
  enabled = true,
  permission = "granted",
  answer = "granted",
  existing = null,
}: Setup = {}) {
  let current = existing;
  const created = fakeSubscription(
    [1, 2, 3],
    "https://fcm.googleapis.com/fcm/send/new",
  );
  const pushManager = {
    getSubscription: vi.fn(() => Promise.resolve(current)),
    subscribe: vi.fn(() => {
      current = created;
      return Promise.resolve(created);
    }),
  };
  const deps = {
    supported: () => true,
    permission: () => permission,
    requestPermission: vi.fn(() => Promise.resolve(answer)),
    registration: () =>
      Promise.resolve({ pushManager } as unknown as ServiceWorkerRegistration),
    config: () =>
      Promise.resolve({ enabled, public_key: enabled ? KEY : null }),
    save: vi.fn(() => Promise.resolve()),
    remove: vi.fn(() => Promise.resolve()),
  } satisfies DevicePushDeps;
  return { deps, pushManager, created };
}

describe("device push", () => {
  it("decodes a base64url key", () => {
    expect([...decodeKey(KEY)]).toEqual([1, 2, 3]);
    expect([...decodeKey("-_8")]).toEqual([251, 255]);
  });

  it("reports a browser without Web Push", async () => {
    const { deps } = setup();
    expect(await readDevicePush({ ...deps, supported: () => false })).toBe(
      "unsupported",
    );
  });

  it("reports a server without a key", async () => {
    const { deps } = setup({ enabled: false });
    expect(await readDevicePush(deps)).toBe("unavailable");
    expect(await enableDevicePush(deps)).toBe("unavailable");
    expect(deps.save).not.toHaveBeenCalled();
  });

  it("asks for permission before the server config arrives, so the ask stays inside the press", async () => {
    const { deps } = setup({ permission: "default" });
    let arrive: (config: PushConfig) => void = () => undefined;
    const config = vi.fn(
      () => new Promise<PushConfig>((resolve) => (arrive = resolve)),
    );

    const result = enableDevicePush({ ...deps, config });

    expect(deps.requestPermission).toHaveBeenCalledTimes(1);
    arrive({ enabled: true, public_key: KEY });
    expect(await result).toBe("on");
  });

  it("subscribes with the server key and saves the subscription", async () => {
    const { deps, pushManager } = setup({ permission: "default" });
    expect(await enableDevicePush(deps)).toBe("on");
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: new Uint8Array([1, 2, 3]),
    });
    expect(deps.save).toHaveBeenCalledWith({
      endpoint: "https://fcm.googleapis.com/fcm/send/new",
      keys: { p256dh: "device-key", auth: "device-secret" },
    });
  });

  it("stops when the person denies notifications", async () => {
    const { deps, pushManager } = setup({ answer: "denied" });
    expect(await enableDevicePush(deps)).toBe("blocked");
    expect(pushManager.subscribe).not.toHaveBeenCalled();
  });

  it("replaces a subscription made with an old key", async () => {
    const old = fakeSubscription([9, 9, 9]);
    const { deps } = setup({ existing: old });
    expect(await readDevicePush(deps)).toBe("off");
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(deps.save).not.toHaveBeenCalled();
  });

  it("saves the current subscription again for the person signed in", async () => {
    const existing = fakeSubscription([1, 2, 3]);
    const { deps } = setup({ existing });
    expect(await readDevicePush(deps)).toBe("on");
    expect(deps.save).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: existing.endpoint }),
    );
  });

  it("removes the subscription from the account and the browser", async () => {
    const existing = fakeSubscription([1, 2, 3]);
    const { deps } = setup({ existing });
    expect(await disableDevicePush(deps)).toBe("off");
    expect(deps.remove).toHaveBeenCalledWith(existing.endpoint);
    expect(existing.unsubscribe).toHaveBeenCalled();
  });
});
