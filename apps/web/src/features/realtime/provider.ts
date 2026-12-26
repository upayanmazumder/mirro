import { removeAwarenessStates, type Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";
import type { RealtimeEvent } from "../../api/gen";
import {
  backoffDelay,
  isOffline,
  parseEvent,
  watchNetwork,
  type TicketSource,
} from "./events";
import {
  awarenessFrame,
  readFrame,
  syncStep1Frame,
  updateFrame,
} from "./frames";

export type ConnectionStatus =
  "connecting" | "connected" | "disconnected" | "stopped";

export type ProviderOptions = {
  doc: Y.Doc;
  awareness: Awareness;
  /** Builds the socket URL for one ticket. The URL changes on every connection. */
  url: (ticket: string) => string;
  ticket: TicketSource;
  createSocket?: (url: string) => WebSocket;
  random?: () => number;
};

/** Close codes after which a new ticket cannot help: no access, or too many read-only writes. */
const FINAL_CLOSE_CODES = new Set([4403, 4404]);

/** The server ends every socket after a fixed time, so the next ticket checks the session and role again. */
const RENEW_CLOSE_CODE = 4410;

/**
 * Syncs one board doc and its awareness over y-protocols.
 * It does not use y-websocket, because each connection needs a new ticket in its URL.
 */
export class MirroProvider {
  status: ConnectionStatus = "disconnected";
  synced = false;

  private readonly doc: Y.Doc;
  private readonly awareness: Awareness;
  private readonly options: ProviderOptions;
  private socket: WebSocket | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** True while a ticket request runs, so a second `connect` cannot open a second socket. */
  private connecting = false;
  private stopped = false;
  private readonly stopNetwork: () => void;
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(event: RealtimeEvent) => void>();
  private readonly finalCloseListeners = new Set<() => void>();

  constructor(options: ProviderOptions) {
    this.options = options;
    this.doc = options.doc;
    this.awareness = options.awareness;
    this.doc.on("update", this.onDocUpdate);
    this.awareness.on("update", this.onAwarenessUpdate);
    this.stopNetwork = watchNetwork({
      offline: this.onOffline,
      online: this.onOnline,
    });
    void this.connect();
  }

  /** Notifies on every change of `status` or `synced`. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onEvent(listener: (event: RealtimeEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  /** Notifies when the server closes with a code that a new ticket cannot fix. */
  onFinalClose(listener: () => void): () => void {
    this.finalCloseListeners.add(listener);
    return () => this.finalCloseListeners.delete(listener);
  }

  /** Closes the connection for good, for example after `board.deleted` or on unmount. */
  destroy(): void {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.stopNetwork();
    // The awareness listener sends this removal, so peers see the user leave before the socket closes.
    removeAwarenessStates(this.awareness, [this.doc.clientID], "destroy");
    this.doc.off("update", this.onDocUpdate);
    this.awareness.off("update", this.onAwarenessUpdate);
    this.closeSocket();
    this.setState("stopped", false);
  }

  private isStopped(): boolean {
    return this.stopped;
  }

  private setState(status: ConnectionStatus, synced: boolean): void {
    if (this.status === status && this.synced === synced) return;
    this.status = status;
    this.synced = synced;
    for (const listener of this.listeners) listener();
  }

  private async connect(): Promise<void> {
    if (this.stopped || this.socket || this.connecting) return;
    if (isOffline()) {
      this.setState("disconnected", false);
      return;
    }
    this.setState("connecting", false);
    this.connecting = true;
    let ticket: string | null;
    try {
      ticket = await this.options.ticket();
    } catch {
      this.connecting = false;
      this.scheduleRetry();
      return;
    }
    this.connecting = false;
    // destroy() can run while the ticket request is in flight.
    if (this.isStopped()) return;
    // The network can drop while the ticket request is in flight. The `online` handler connects again.
    if (isOffline()) {
      this.setState("disconnected", false);
      return;
    }
    if (ticket === null) {
      this.destroy();
      return;
    }
    const create =
      this.options.createSocket ?? ((url: string) => new WebSocket(url));
    const socket = create(this.options.url(ticket));
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.onopen = () => {
      this.setState("connected", false);
      this.send(syncStep1Frame(this.doc));
      if (this.awareness.getLocalState() !== null)
        this.send(awarenessFrame(this.awareness, [this.doc.clientID]));
    };
    socket.onmessage = (message: MessageEvent<ArrayBuffer>) =>
      this.onMessage(new Uint8Array(message.data));
    socket.onclose = (event) => this.onClose(socket, event.code);
  }

  private onMessage(data: Uint8Array): void {
    const frame = readFrame(data, this.doc, this.awareness, this);
    if (frame.kind === "sync") {
      if (frame.reply) this.send(frame.reply);
      if (frame.syncedNow && !this.synced) {
        this.attempt = 0;
        this.setState("connected", true);
      }
    } else if (frame.kind === "event") {
      const event = parseEvent(frame.json);
      if (event) for (const listener of this.eventListeners) listener(event);
    }
  }

  private onClose(socket: WebSocket, code: number): void {
    if (this.socket !== socket) return;
    this.socket = null;
    this.dropPeers();
    if (this.stopped) return;
    if (FINAL_CLOSE_CODES.has(code)) {
      this.destroy();
      for (const listener of this.finalCloseListeners) listener();
      return;
    }
    if (code === RENEW_CLOSE_CODE) {
      // This is routine, not a failure, so it skips the backoff wait.
      this.attempt = 0;
      void this.connect();
      return;
    }
    this.scheduleRetry();
  }

  /** Peers on a closed socket can no longer send their leave, so their cursors go now. */
  private dropPeers(): void {
    const others = [...this.awareness.getStates().keys()].filter(
      (client) => client !== this.doc.clientID,
    );
    removeAwarenessStates(this.awareness, others, this);
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    this.setState("disconnected", false);
    if (isOffline()) return;
    const delay = backoffDelay(
      this.attempt,
      this.options.random ?? Math.random,
    );
    this.attempt += 1;
    this.retryTimer = setTimeout(() => void this.connect(), delay);
  }

  private closeSocket(): void {
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  private send(frame: Uint8Array<ArrayBuffer>): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(frame);
  }

  private readonly onDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin !== this) this.send(updateFrame(update));
  };

  private readonly onAwarenessUpdate = (
    change: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => {
    if (origin === this) return;
    this.send(
      awarenessFrame(this.awareness, [
        ...change.added,
        ...change.updated,
        ...change.removed,
      ]),
    );
  };

  /** The board keeps working from the local doc. The status tells the user at once. */
  private readonly onOffline = () => {
    if (this.stopped) return;
    clearTimeout(this.retryTimer);
    if (this.socket !== null) {
      this.closeSocket();
      this.dropPeers();
    }
    this.setState("disconnected", false);
  };

  /** A device that comes back online skips the rest of the backoff wait. */
  private readonly onOnline = () => {
    if (this.socket || this.stopped) return;
    clearTimeout(this.retryTimer);
    this.attempt = 0;
    void this.connect();
  };
}
