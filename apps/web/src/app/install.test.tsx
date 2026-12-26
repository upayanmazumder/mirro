import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DISMISSED_KEY = "mirro.install-dismissed-at";

/** Each test starts with fresh install state, because the module keeps the toast key and dismissal flag. */
async function load() {
  vi.resetModules();
  const [{ useInstallOffer }, { installMirro }, { toasts }] = await Promise.all(
    [import("./install"), import("../lib/install"), import("../ui/Toasts")],
  );
  return { useInstallOffer, installMirro, toasts };
}

describe("install toasts", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
    );
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: false }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("closes the offer and the manual hint when the signed-in layout unmounts, without a dismissal", async () => {
    const { useInstallOffer, installMirro, toasts } = await load();
    const { unmount } = renderHook(() => useInstallOffer());
    act(() => installMirro());
    expect(toasts.visibleToasts.length).toBe(2);

    unmount();

    expect(toasts.visibleToasts.length).toBe(0);
    expect(localStorage.getItem(DISMISSED_KEY)).toBeNull();
  });

  it("starts the quiet period when a person closes the offer", async () => {
    const { useInstallOffer, toasts } = await load();
    renderHook(() => useInstallOffer());
    const key = toasts.visibleToasts[0]?.key;
    expect(key).toBeDefined();

    act(() => toasts.close(key ?? ""));

    expect(Number(localStorage.getItem(DISMISSED_KEY))).toBeGreaterThan(0);
  });
});
