import type { RealtimeEvent } from "../../api/gen";
import { readEventFrame } from "./frames";
import { backoffDelay, parseEvent, type TicketSource } from "./provider";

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
  private stopped = false;

  constructor(options: NotificationSocketOptions) {
    this.options = options;
    void this.connect();
  }

  onEvent(listener: (event: RealtimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  private isStopped(): boolean {
    return this.stopped;
  }

  private async connect(): Promise<void> {
    if (this.stopped || this.socket) return;
    let ticket: string | null;
    try {
      ticket = await this.options.ticket();
    } catch {
      this.scheduleRetry();
      return;
    }
    // destroy() can run while the ticket request is in flight.
    if (this.isStopped()) return;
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
    if (this.stopped) return;
    const delay = backoffDelay(
      this.attempt,
      this.options.random ?? Math.random,
    );
    this.attempt += 1;
    this.retryTimer = setTimeout(() => void this.connect(), delay);
  }
}
