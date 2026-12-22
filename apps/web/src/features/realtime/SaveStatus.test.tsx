import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConnectionStatus as Status, MirroProvider } from "./provider";
import { SaveStatus } from "./SaveStatus";

function fakeProvider() {
  const listeners = new Set<() => void>();
  const provider = {
    status: "connecting" as Status,
    synced: false,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const set = (status: Status, synced: boolean) =>
    act(() => {
      provider.status = status;
      provider.synced = synced;
      for (const listener of listeners) listener();
    });
  return { provider: provider as unknown as MirroProvider, set };
}

function setBrowserOnline(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  });
}

describe("SaveStatus", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says saved only after the board synced, and tells the user when changes stay on the device", () => {
    const { provider, set } = fakeProvider();
    render(<SaveStatus provider={provider} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Connecting");
    set("connected", false);
    expect(status).toHaveTextContent("Connecting");
    set("connected", true);
    expect(status).toHaveTextContent("Saved");
    set("disconnected", false);
    expect(status).toHaveTextContent(
      "Reconnecting. Your changes are kept on this device.",
    );
    set("stopped", false);
    expect(status).toHaveTextContent("This board is unavailable.");
  });

  it("says offline only when the browser has no network", () => {
    const { provider, set } = fakeProvider();
    render(<SaveStatus provider={provider} />);
    const status = screen.getByRole("status");
    set("connected", true);

    setBrowserOnline(false);
    set("disconnected", false);
    expect(status).toHaveTextContent(
      "Offline. Your changes are kept on this device.",
    );
    expect(status).not.toHaveTextContent("Reconnecting");

    // The network returns before the socket does.
    setBrowserOnline(true);
    expect(status).toHaveTextContent(
      "Reconnecting. Your changes are kept on this device.",
    );
    expect(status).not.toHaveTextContent(/offline/i);

    set("connected", true);
    expect(status).toHaveTextContent("Saved");
  });

  it("says reconnecting when only the server is out of reach", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const { provider, set } = fakeProvider();
    render(<SaveStatus provider={provider} />);
    set("disconnected", false);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Reconnecting. Your changes are kept on this device.",
    );
    expect(screen.getByRole("status")).not.toHaveTextContent(/offline/i);
  });
});
