import * as encoding from "lib0/encoding";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RealtimeEvent } from "../../api/gen";
import { NotificationSocket } from "./notificationSocket";

class FakeSocket {
  binaryType = "blob";
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: ArrayBuffer }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  closed = false;
  constructor(readonly url: string) {}
  close() {
    this.closed = true;
  }
}

function eventFrame(json: string, tag = 100) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, tag);
  encoding.writeVarString(encoder, json);
  return encoding.toUint8Array(encoder).buffer;
}

function setup(ticket: () => Promise<string | null>) {
  const sockets: FakeSocket[] = [];
  const socket = new NotificationSocket({
    url: (value) => `wss://sync.test/v1/notifications?ticket=${value}`,
    ticket,
    random: () => 1,
    createSocket: (url) => {
      const fake = new FakeSocket(url);
      sockets.push(fake);
      return fake as unknown as WebSocket;
    },
  });
  return { socket, sockets };
}

const created: RealtimeEvent = {
  type: "notification.created",
  notification: {
    id: "n1",
    kind: "mention",
    board_id: "b1",
    board_name: "Retro",
    actor_name: "Olive",
    thread_id: "t1",
    comment_id: "c1",
    ai_job_id: null,
    actor_id: "u1",
    read_at: null,
    created_at: "2026-12-21T10:00:00Z",
  },
};

describe("NotificationSocket", () => {
  afterEach(() => vi.useRealTimers());

  it("connects with a ticket and passes only event frames on", async () => {
    const { socket, sockets } = setup(() => Promise.resolve("t1"));
    const listener = vi.fn();
    socket.onEvent(listener);
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    expect(sockets[0]?.url).toContain("ticket=t1");
    sockets[0]?.onmessage?.({ data: eventFrame("{}", 0) });
    sockets[0]?.onmessage?.({ data: eventFrame("not json") });
    sockets[0]?.onmessage?.({ data: eventFrame(JSON.stringify(created)) });
    expect(listener.mock.calls).toEqual([[created]]);
    socket.destroy();
    expect(sockets[0]?.closed).toBe(true);
  });

  it("reconnects with a new ticket after the socket closes", async () => {
    vi.useFakeTimers();
    let count = 0;
    const { socket, sockets } = setup(() => Promise.resolve(`t${++count}`));
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    sockets[0]?.onclose?.({ code: 1006 });
    await vi.advanceTimersByTimeAsync(500);
    expect(sockets).toHaveLength(2);
    expect(sockets[1]?.url).toContain("ticket=t2");
    socket.destroy();
  });

  it("closes on offline and reconnects at once on online", async () => {
    vi.useFakeTimers();
    let count = 0;
    const { socket, sockets } = setup(() => Promise.resolve(`t${++count}`));
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    expect(sockets[0]?.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);

    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(2);
    socket.destroy();
    onLine.mockRestore();
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(2);
  });

  it("stops when the user has no session", async () => {
    vi.useFakeTimers();
    const { sockets } = setup(() => Promise.resolve(null));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(0);
  });
});
