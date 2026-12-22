import { LOCAL_ORIGIN } from "@mirro/board-model";
import * as encoding from "lib0/encoding";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { awarenessFrame, readFrame, syncStep1Frame } from "./frames";
import {
  BACKOFF_BASE_MS,
  BACKOFF_CAP_MS,
  backoffDelay,
  MESSAGE_EVENT,
  type TicketSource,
} from "./events";
import { MirroProvider } from "./provider";

class FakeSocket {
  readyState = 0;
  binaryType = "blob";
  sent: Uint8Array[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: ArrayBuffer }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  send(frame: Uint8Array) {
    this.sent.push(frame);
  }

  close() {
    this.readyState = 3;
  }

  open() {
    this.readyState = WebSocket.OPEN;
    this.onopen?.();
  }

  receive(frame: Uint8Array) {
    this.onmessage?.({ data: frame.slice().buffer });
  }

  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

/** Plays the sync service for one socket: it answers each client frame from its own doc. */
function serve(socket: FakeSocket, doc: Y.Doc, awareness: Awareness) {
  let handled = 0;
  return () => {
    while (handled < socket.sent.length) {
      const frame = socket.sent[handled++];
      if (!frame) continue;
      const result = readFrame(frame, doc, awareness, "server");
      if (result.kind === "sync" && result.reply) socket.receive(result.reply);
    }
  };
}

function eventFrame(json: string): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_EVENT);
  encoding.writeVarString(encoder, json);
  return encoding.toUint8Array(encoder);
}

function countingTickets(): Mock<TicketSource> {
  let count = 0;
  return vi.fn<TicketSource>(() => {
    count += 1;
    return Promise.resolve(`t${count}`);
  });
}

function setup(ticket: Mock<TicketSource> = countingTickets()) {
  const sockets: FakeSocket[] = [];
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  const provider = new MirroProvider({
    doc,
    awareness,
    url: (value) => `wss://sync.test/v1/boards/b1?ticket=${value}`,
    ticket,
    random: () => 1,
    createSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
  });
  const last = () => {
    const socket = sockets.at(-1);
    if (!socket) throw new Error("No socket was opened.");
    return socket;
  };
  return { doc, awareness, provider, sockets, ticket, last };
}

describe("backoffDelay", () => {
  it("uses full jitter on a doubling step with a 15 s cap", () => {
    expect(backoffDelay(0, () => 1)).toBe(BACKOFF_BASE_MS);
    expect(backoffDelay(3, () => 1)).toBe(4000);
    expect(backoffDelay(20, () => 1)).toBe(BACKOFF_CAP_MS);
    expect(backoffDelay(3, () => 0.25)).toBe(1000);
    expect(backoffDelay(3, () => 0)).toBe(0);
  });
});

describe("MirroProvider", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("syncs both ways and reports synced after sync step 2", async () => {
    const { doc, provider, last } = setup();
    await vi.advanceTimersByTimeAsync(0);
    const server = new Y.Doc();
    server.getMap("objects").set("a", new Y.Map());
    const socket = last();
    const pump = serve(socket, server, new Awareness(server));

    socket.open();
    expect(provider.status).toBe("connected");
    expect(provider.synced).toBe(false);
    pump();
    expect(provider.synced).toBe(true);
    expect(doc.getMap("objects").has("a")).toBe(true);

    doc.transact(
      () => doc.getMap("objects").set("b", new Y.Map()),
      LOCAL_ORIGIN,
    );
    pump();
    expect(server.getMap("objects").has("b")).toBe(true);
    provider.destroy();
  });

  it("sends edits made offline once it reconnects", async () => {
    const { doc, provider, last } = setup();
    await vi.advanceTimersByTimeAsync(0);
    last().drop(1006);
    expect(provider.status).toBe("disconnected");
    doc.transact(
      () => doc.getMap("objects").set("offline", new Y.Map()),
      LOCAL_ORIGIN,
    );

    await vi.advanceTimersByTimeAsync(BACKOFF_BASE_MS);
    const server = new Y.Doc();
    const socket = last();
    const pump = serve(socket, server, new Awareness(server));
    socket.open();
    socket.receive(syncStep1Frame(server));
    pump();
    expect(server.getMap("objects").has("offline")).toBe(true);
    provider.destroy();
  });

  it("fetches a fresh ticket for every connection and backs off between tries", async () => {
    const { provider, sockets, ticket, last } = setup();
    await vi.advanceTimersByTimeAsync(0);
    last().drop(1006);
    await vi.advanceTimersByTimeAsync(BACKOFF_BASE_MS - 1);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    last().drop(4429);
    await vi.advanceTimersByTimeAsync(BACKOFF_BASE_MS * 2);
    expect(ticket).toHaveBeenCalledTimes(3);
    expect(sockets.map((socket) => socket.url)).toEqual([
      "wss://sync.test/v1/boards/b1?ticket=t1",
      "wss://sync.test/v1/boards/b1?ticket=t2",
      "wss://sync.test/v1/boards/b1?ticket=t3",
    ]);
    provider.destroy();
  });

  it("retries when the ticket request fails", async () => {
    const ticket = vi
      .fn<TicketSource>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue("t");
    const { provider, sockets } = setup(ticket);
    await vi.advanceTimersByTimeAsync(0);
    expect(provider.status).toBe("disconnected");
    await vi.advanceTimersByTimeAsync(BACKOFF_BASE_MS);
    expect(sockets).toHaveLength(1);
    provider.destroy();
  });

  it("stops when the user loses access", async () => {
    const { provider, sockets, last } = setup();
    const finalClose = vi.fn();
    provider.onFinalClose(finalClose);
    await vi.advanceTimersByTimeAsync(0);
    last().drop(1006);
    expect(finalClose).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    last().drop(4403);
    await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    expect(provider.status).toBe("stopped");
    expect(finalClose).toHaveBeenCalledOnce();
    expect(sockets).toHaveLength(2);

    const denied = setup(vi.fn<TicketSource>(() => Promise.resolve(null)));
    await vi.advanceTimersByTimeAsync(0);
    expect(denied.provider.status).toBe("stopped");
    expect(denied.sockets).toHaveLength(0);
  });

  it("renews the ticket at once when the server ends a long-lived socket", async () => {
    const { provider, sockets, ticket, last } = setup();
    await vi.advanceTimersByTimeAsync(0);
    last().drop(4410);
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(2);
    expect(ticket).toHaveBeenCalledTimes(2);
    expect(sockets[1]?.url).toContain("ticket=t2");
    provider.destroy();
  });

  it("reconnects at once when the device comes back online", async () => {
    const { provider, sockets, last } = setup();
    await vi.advanceTimersByTimeAsync(0);
    last().drop(1006);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(2);
    provider.destroy();
  });

  it("shows offline at once, waits for online, and then skips the backoff", async () => {
    const { provider, sockets, last } = setup();
    await vi.advanceTimersByTimeAsync(0);
    last().open();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    expect(provider.status).toBe("disconnected");
    expect(last().readyState).toBe(3);
    // The dead socket's late close event must not start a retry.
    last().drop(1006);
    await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    expect(sockets).toHaveLength(1);

    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(2);
    provider.destroy();
    onLine.mockRestore();
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(provider.status).toBe("stopped");
    expect(sockets).toHaveLength(2);
  });

  it("passes typed events to listeners and ignores bad payloads", async () => {
    const { provider, last } = setup();
    await vi.advanceTimersByTimeAsync(0);
    const listener = vi.fn();
    provider.onEvent(listener);
    last().open();
    last().receive(eventFrame("not json"));
    last().receive(eventFrame(JSON.stringify({ board_id: "b1" })));
    last().receive(
      eventFrame(JSON.stringify({ type: "board.deleted", board_id: "b1" })),
    );
    expect(listener).toHaveBeenCalledExactlyOnceWith({
      type: "board.deleted",
      board_id: "b1",
    });
    provider.destroy();
  });

  it("sends local awareness and drops remote states when the socket closes", async () => {
    const { awareness, provider, last } = setup();
    await vi.advanceTimersByTimeAsync(0);
    const server = new Y.Doc();
    const serverAwareness = new Awareness(server);
    const socket = last();
    const pump = serve(socket, server, serverAwareness);
    socket.open();
    awareness.setLocalState({ user: { id: "u1" } });
    pump();
    expect(serverAwareness.getStates().get(awareness.clientID)).toEqual({
      user: { id: "u1" },
    });

    const peer = new Awareness(new Y.Doc());
    peer.setLocalState({ user: { id: "u2" } });
    socket.receive(awarenessFrame(peer, [peer.clientID]));
    expect(awareness.getStates().has(peer.clientID)).toBe(true);
    socket.drop(1006);
    expect(awareness.getStates().has(peer.clientID)).toBe(false);
    provider.destroy();
  });

  it("notifies subscribers and stops for good on destroy", async () => {
    const { provider, sockets } = setup();
    const listener = vi.fn();
    provider.subscribe(listener);
    await vi.advanceTimersByTimeAsync(0);
    provider.destroy();
    expect(provider.status).toBe("stopped");
    expect(listener).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    expect(sockets).toHaveLength(1);
  });
});
