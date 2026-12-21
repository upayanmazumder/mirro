import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ConnectionStatus } from "./ConnectionStatus";
import type { ConnectionStatus as Status, MirroProvider } from "./provider";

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

describe("ConnectionStatus", () => {
  it("tells the user when changes stay on the device", () => {
    const { provider, set } = fakeProvider();
    render(<ConnectionStatus provider={provider} />);
    expect(screen.getByRole("status")).toHaveTextContent("Connecting.");
    set("connected", false);
    expect(screen.getByRole("status")).toHaveTextContent("Loading the board.");
    set("connected", true);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    set("disconnected", false);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your changes stay on this device",
    );
  });
});
