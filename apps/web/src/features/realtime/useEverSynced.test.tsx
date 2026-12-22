import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BoardRealtime } from "./connection";
import type { MirroProvider } from "./provider";
import { useEverSynced } from "./useBoardRealtime";

function fakeRealtime() {
  const listeners = new Set<() => void>();
  const provider = {
    synced: false,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const set = (synced: boolean) =>
    act(() => {
      provider.synced = synced;
      for (const listener of listeners) listener();
    });
  return {
    realtime: {
      provider: provider as unknown as MirroProvider,
    } as BoardRealtime,
    set,
  };
}

describe("useEverSynced", () => {
  it("stays true when the socket drops, and starts over for the next board", () => {
    const first = fakeRealtime();
    const second = fakeRealtime();
    const { result, rerender } = renderHook<
      boolean,
      { realtime: BoardRealtime | null }
    >(({ realtime }) => useEverSynced(realtime), {
      initialProps: { realtime: first.realtime },
    });
    expect(result.current).toBe(false);
    first.set(true);
    expect(result.current).toBe(true);
    first.set(false);
    expect(result.current).toBe(true);

    // The route component stays mounted when the board id changes: the old board closes, then the next one opens.
    rerender({ realtime: null });
    expect(result.current).toBe(false);
    rerender({ realtime: second.realtime });
    expect(result.current).toBe(false);
    second.set(true);
    expect(result.current).toBe(true);
  });
});
