import { IndexeddbPersistence } from "y-indexeddb";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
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
): BoardRealtime {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  // Presence starts once the presence feature sets the user, so peers never see an empty state.
  awareness.setLocalState(null);
  const persistence = new IndexeddbPersistence(`mirro:board:${boardId}`, doc);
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
    if (event.type === "board.deleted") provider.destroy();
  });

  return {
    doc,
    awareness,
    provider,
    close: () => {
      stopReady();
      stopEvents();
      provider.destroy();
      awareness.destroy();
      void persistence.destroy().then(() => doc.destroy());
    },
  };
}
