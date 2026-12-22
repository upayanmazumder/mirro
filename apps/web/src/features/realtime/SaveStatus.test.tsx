import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

describe("SaveStatus", () => {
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
      "Offline. Your changes are kept on this device.",
    );
    set("stopped", false);
    expect(status).toHaveTextContent("This board is unavailable.");
  });
});
