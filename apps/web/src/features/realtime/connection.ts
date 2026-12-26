import { IndexeddbPersistence } from "y-indexeddb";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { boardCacheName } from "./boardCache";
import { markBoardReadyAfterPaint } from "./boardReady";
import { MirroProvider } from "./provider";
import { boardSocketUrl, boardTicketSource } from "./ticket";

export type BoardRealtime = {
  doc: Y.Doc;
  awareness: Awareness;
  provider: MirroProvider;
  close: () => void;
};

/** Opens the doc from IndexedDB first, so the board shows and accepts edits while offline. */
export function openBoardRealtime(
  boardId: string,
  syncUrl: string,
  userId: string,
): BoardRealtime {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  // Presence starts once the presence feature sets the user, so peers never see an empty state.
  awareness.setLocalState(null);
  const persistence = new IndexeddbPersistence(
    boardCacheName(userId, boardId),
    doc,
  );
  let cleared = false;
  // A deleted board or lost access ends the board for this user, so its local copy goes too.
  const clearCache = () => {
    if (cleared) return;
    cleared = true;
    void persistence.clearData();
  };
  const provider = new MirroProvider({
    doc,
    awareness,
    url: boardSocketUrl(syncUrl, boardId),
    ticket: boardTicketSource(boardId),
  });
  const stopReady = provider.subscribe(() => {
    if (!provider.synced) return;
    stopReady();
    markBoardReadyAfterPaint(boardId);
  });
  const stopEvents = provider.onEvent((event) => {
    if (event.type !== "board.deleted") return;
    provider.destroy();
    clearCache();
  });
  const stopFinal = provider.onFinalClose(clearCache);

  return {
    doc,
    awareness,
    provider,
    close: () => {
      stopReady();
      stopEvents();
      stopFinal();
      provider.destroy();
      awareness.destroy();
      if (cleared) doc.destroy();
      else void persistence.destroy().then(() => doc.destroy());
    },
  };
}
