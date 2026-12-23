import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";
import { colorFor } from "../../lib/cursorColors";
import { createLocalPresence, type LocalPresence } from "./localPresence";
import { peersOf, type Peer } from "./state";

const snapshots = new WeakMap<Awareness, Peer[]>();

export function usePeers(awareness: Awareness): Peer[] {
  const subscribe = useCallback(
    (notify: () => void) => {
      const onChange = () => {
        snapshots.set(awareness, peersOf(awareness));
        notify();
      };
      awareness.on("change", onChange);
      return () => awareness.off("change", onChange);
    },
    [awareness],
  );
  return useSyncExternalStore(subscribe, () => {
    let peers = snapshots.get(awareness);
    if (!peers) {
      peers = peersOf(awareness);
      snapshots.set(awareness, peers);
    }
    return peers;
  });
}

/** Publishes this user's presence while the caller is mounted. */
export function useLocalPresence(
  awareness: Awareness,
  user: { id: string; name: string },
): LocalPresence {
  const { id, name } = user;
  const presence = useMemo(
    () => createLocalPresence(awareness, { id, name, color: colorFor(id) }),
    [awareness, id, name],
  );
  useEffect(() => {
    presence.start();
    return presence.stop;
  }, [presence]);
  return presence;
}

const docVersions = new WeakMap<Y.Doc, number>();

/** Changes whenever the doc changes, so outlines follow objects that peers move. */
export function useDocVersion(doc: Y.Doc): number {
  const subscribe = useCallback(
    (notify: () => void) => {
      const onUpdate = () => {
        docVersions.set(doc, (docVersions.get(doc) ?? 0) + 1);
        notify();
      };
      doc.on("update", onUpdate);
      return () => doc.off("update", onUpdate);
    },
    [doc],
  );
  return useSyncExternalStore(subscribe, () => docVersions.get(doc) ?? 0);
}
