import type { RealtimeEvent } from "../../api/gen";
import {
  backoffDelay,
  isOffline,
  parseEvent,
  readEventFrame,
  watchNetwork,
  type TicketSource,
} from "./events";

export type NotificationSocketOptions = {
  url: (ticket: string) => string;
  ticket: TicketSource;
  createSocket?: (url: string) => WebSocket;
  random?: () => number;
};

/**
 * Receives the user's notification events. It gets a new ticket for every connection and
 * reconnects with the same full-jitter backoff as the board provider.
 */
export class NotificationSocket {
  private readonly options: NotificationSocketOptions;
  private readonly listeners = new Set<(event: RealtimeEvent) => void>();
  private socket: WebSocket | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** True while a ticket request runs, so a second `connect` cannot open a second socket. */
  private connecting = false;
  private stopped = false;
  private readonly stopNetwork: () => void;

  constructor(options: NotificationSocketOptions) {
    this.options = options;
    this.stopNetwork = watchNetwork({
      offline: this.onOffline,
      online: this.onOnline,
    });
    void this.connect();
  }

  onEvent(listener: (event: RealtimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.stopNetwork();
    this.closeSocket();
  }

  private closeSocket(): void {
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  private isStopped(): boolean {
    return this.stopped;
  }

  private async connect(): Promise<void> {
    if (this.stopped || this.socket || this.connecting || isOffline()) return;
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
    if (isOffline()) return;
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
      this.attempt = 0;
    };
    socket.onmessage = (message: MessageEvent<ArrayBuffer>) => {
      const json = readEventFrame(new Uint8Array(message.data));
      const event = json === null ? null : parseEvent(json);
      if (event) for (const listener of this.listeners) listener(event);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (this.stopped || isOffline()) return;
    const delay = backoffDelay(
      this.attempt,
      this.options.random ?? Math.random,
    );
    this.attempt += 1;
    this.retryTimer = setTimeout(() => void this.connect(), delay);
  }

  /** A dead socket can stay open after the network drops, so it closes now. */
  private readonly onOffline = () => {
    if (this.stopped) return;
    clearTimeout(this.retryTimer);
    this.closeSocket();
  };

  /** A device that comes back online skips the rest of the backoff wait. */
  private readonly onOnline = () => {
    if (this.socket || this.stopped) return;
    clearTimeout(this.retryTimer);
    this.attempt = 0;
    void this.connect();
  };
}
