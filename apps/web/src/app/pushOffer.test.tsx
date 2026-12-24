import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevicePushState } from "../features/notifications/devicePush";
import { showInstallToast } from "../lib/install";
import { toasts } from "../ui/Toasts";
import { usePushOffer } from "./pushOffer";

const DISMISSED_KEY = "mirro.push-offer-dismissed-at";

const push = vi.hoisted(() => ({
  read: vi.fn<() => Promise<DevicePushState>>(),
  enable: vi.fn<() => Promise<DevicePushState>>(),
}));

vi.mock("../features/notifications/devicePush", () => ({
  readDevicePush: push.read,
  enableDevicePush: push.enable,
  disableDevicePush: vi.fn(),
}));

function render() {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => usePushOffer(), { wrapper });
}

async function wait(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

function offers() {
  return toasts.visibleToasts.filter(
    (toast) => toast.content.title === "Turn on notifications",
  );
}

/** Presses the button the way the toast region does: run the action, then close the toast. */
function pressTurnOn() {
  const toast = offers()[0];
  if (toast?.content.action === undefined) throw new Error("No offer.");
  act(() => {
    toast.content.action?.onAction();
    toasts.close(toast.key);
  });
}

describe("push offer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    push.read.mockResolvedValue("off");
    push.enable.mockResolvedValue("on");
    for (const toast of [...toasts.visibleToasts]) toasts.close(toast.key);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("offers after the delay when push is off", async () => {
    render();
    await wait(2900);
    expect(offers()).toHaveLength(0);

    await wait(200);
    expect(offers()).toHaveLength(1);
  });

  it.each(["unsupported", "unavailable", "blocked", "on"] as const)(
    "shows nothing when push is %s",
    async (state) => {
      push.read.mockResolvedValue(state);
      render();
      await wait(5000);
      expect(offers()).toHaveLength(0);
    },
  );

  it("shows nothing when the state cannot be read", async () => {
    push.read.mockRejectedValue(
      new Error("The service worker is not running."),
    );
    render();
    await wait(5000);
    expect(toasts.visibleToasts).toHaveLength(0);
  });

  it("stays away for 14 days after a dismissal", async () => {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    render();
    await wait(5000);
    expect(offers()).toHaveLength(0);
    expect(push.read).not.toHaveBeenCalled();
  });

  it("returns once the quiet period is over", async () => {
    localStorage.setItem(
      DISMISSED_KEY,
      String(Date.now() - 15 * 24 * 60 * 60 * 1000),
    );
    render();
    await wait(3100);
    expect(offers()).toHaveLength(1);
  });

  it("starts the quiet period when a person closes the offer", async () => {
    render();
    await wait(3100);
    act(() => toasts.close(offers()[0]?.key ?? ""));
    expect(Number(localStorage.getItem(DISMISSED_KEY))).toBeGreaterThan(0);
  });

  it("closes without a dismissal when the signed-in layout unmounts", async () => {
    const { unmount } = render();
    await wait(3100);
    expect(offers()).toHaveLength(1);

    unmount();

    expect(offers()).toHaveLength(0);
    expect(localStorage.getItem(DISMISSED_KEY)).toBeNull();
  });

  it("waits for an open install toast to close", async () => {
    let installKey = "";
    act(() => {
      installKey = showInstallToast({
        title: "Install Mirro",
        persistent: true,
      });
    });
    render();
    await wait(5000);
    expect(offers()).toHaveLength(0);

    act(() => toasts.close(installKey));
    await wait(10);
    expect(offers()).toHaveLength(1);
  });

  it("Turn on enables push once, confirms it and starts the quiet period", async () => {
    render();
    await wait(3100);

    pressTurnOn();
    // The browser asks for permission only inside the press, so enabling starts before any timer or microtask runs.
    expect(push.enable).toHaveBeenCalledTimes(1);
    await wait(10);

    expect(push.enable).toHaveBeenCalledTimes(1);
    expect(offers()).toHaveLength(0);
    expect(toasts.visibleToasts.map((toast) => toast.content.title)).toContain(
      "Notifications are on.",
    );
    expect(Number(localStorage.getItem(DISMISSED_KEY))).toBeGreaterThan(0);
  });

  it("tells the person when the browser blocks notifications", async () => {
    push.enable.mockResolvedValue("blocked");
    render();
    await wait(3100);

    pressTurnOn();
    await wait(10);

    expect(toasts.visibleToasts.map((toast) => toast.content.title)).toContain(
      "Notifications are blocked. Allow them in your browser settings.",
    );
  });

  it("shows no result toast when the person closes the browser prompt", async () => {
    push.enable.mockResolvedValue("off");
    render();
    await wait(3100);

    pressTurnOn();
    await wait(10);

    expect(toasts.visibleToasts).toHaveLength(0);
  });

  it("shows the error when push cannot be turned on", async () => {
    push.enable.mockRejectedValue(new Error("Nope."));
    render();
    await wait(3100);

    pressTurnOn();
    await wait(10);

    const titles = toasts.visibleToasts.map((toast) => toast.content.title);
    expect(titles).not.toContain("Notifications are on.");
    expect(
      toasts.visibleToasts.some((toast) => toast.content.tone === "danger"),
    ).toBe(true);
  });
});
