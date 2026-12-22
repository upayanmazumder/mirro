import { useSuspenseQuery } from "@tanstack/react-query";
import { useCallback, useState, useSyncExternalStore } from "react";
import { configQuery } from "../../api/client";
import { session } from "../auth/session";
import { openBoardRealtime, type BoardRealtime } from "./connection";
import type { ConnectionStatus, MirroProvider } from "./provider";

export type { BoardRealtime } from "./connection";

const open = new Map<string, BoardRealtime>();

/**
 * Opens the realtime doc for one board while the caller is mounted.
 * Call it once per board page and pass the result down.
 */
export function useBoardRealtime(boardId: string): BoardRealtime | null {
  const { data: config } = useSuspenseQuery(configQuery());
  const subscribe = useCallback(
    (notify: () => void) => {
      const realtime = openBoardRealtime(
        boardId,
        config.sync_url,
        session.user()?.id ?? "guest",
      );
      open.set(boardId, realtime);
      notify();
      return () => {
        if (open.get(boardId) === realtime) open.delete(boardId);
        realtime.close();
        notify();
      };
    },
    [boardId, config.sync_url],
  );
  return useSyncExternalStore(subscribe, () => open.get(boardId) ?? null);
}

/**
 * True once the doc has held the server copy at least once, and stays true when the socket drops.
 * Until then an empty doc means "not loaded yet", not "empty board".
 */
export function useEverSynced(realtime: BoardRealtime | null): boolean {
  const provider = realtime?.provider ?? null;
  const subscribe = useCallback(
    (notify: () => void) => provider?.subscribe(notify) ?? (() => undefined),
    [provider],
  );
  const synced = useSyncExternalStore(
    subscribe,
    () => provider?.synced ?? false,
  );
  const [latched, setLatched] = useState<MirroProvider | null>(null);
  if (synced && provider !== null && latched !== provider) setLatched(provider);
  return synced || (provider !== null && latched === provider);
}

export function useConnection(provider: MirroProvider): {
  status: ConnectionStatus;
  synced: boolean;
} {
  const subscribe = useCallback(
    (notify: () => void) => provider.subscribe(notify),
    [provider],
  );
  const status = useSyncExternalStore(subscribe, () => provider.status);
  const synced = useSyncExternalStore(subscribe, () => provider.synced);
  return { status, synced };
}
