import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/errors";
import type { Session } from "../../api/gen";
import { createSession, type Message, type SessionDeps } from "./session";

const NOW = Date.parse("2026-12-21T10:00:00Z");
const user = {
  id: "6f1c1a5e-0000-4000-8000-000000000001",
  email: "olive@mirro.demo",
  name: "Olive",
  avatar_url: null,
};

function sessionFor(token: string, minutes: number): Session {
  return {
    access_token: token,
    expires_at: new Date(NOW + minutes * 60_000).toISOString(),
    user,
  };
}

class FakeChannel {
  peers: FakeChannel[] = [];
  listener: ((event: MessageEvent<Message>) => void) | null = null;
  postMessage(data: Message) {
    for (const peer of this.peers)
      peer.listener?.({ data } as MessageEvent<Message>);
  }
  addEventListener(
    _type: "message",
    listener: (event: MessageEvent<Message>) => void,
  ) {
    this.listener = listener;
  }
}

/** One lock shared by every tab in a test, like navigator.locks in one browser profile. */
function sharedLock() {
  let tail = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

function tab(overrides: Partial<SessionDeps> = {}) {
  const channel = new FakeChannel();
  const deps: SessionDeps = {
    requestRefresh: vi.fn(),
    requestLogout: vi.fn().mockResolvedValue(undefined),
    withLock: (task) => task(),
    channel,
    now: () => NOW,
    ...overrides,
  };
  return { store: createSession(deps), deps, channel };
}

describe("session", () => {
  it("returns the current token while it has more than a minute left", async () => {
    const { store, deps } = tab();
    store.signIn(sessionFor("a", 10));
    await expect(store.accessToken()).resolves.toBe("a");
    expect(deps.requestRefresh).not.toHaveBeenCalled();
  });

  it("refreshes a token that expires within a minute", async () => {
    const { store } = tab({
      requestRefresh: vi.fn().mockResolvedValue(sessionFor("b", 10)),
    });
    store.signIn(sessionFor("a", 0.5));
    await expect(store.accessToken()).resolves.toBe("b");
  });

  it("sends one refresh request for concurrent callers in a tab", async () => {
    const requestRefresh = vi.fn().mockResolvedValue(sessionFor("b", 10));
    const { store } = tab({ requestRefresh });
    const results = await Promise.all([
      store.refresh(),
      store.refresh(),
      store.refresh(),
    ]);
    expect(requestRefresh).toHaveBeenCalledOnce();
    expect(results.map((result) => result?.access_token)).toEqual([
      "b",
      "b",
      "b",
    ]);
  });

  it("reuses a token that another tab refreshed while this tab waited for the lock", async () => {
    let now = NOW;
    const withLock = sharedLock();
    const requestA = vi.fn(() => {
      now += 10;
      return Promise.resolve(sessionFor("from-a", 10));
    });
    const requestB = vi.fn().mockResolvedValue(sessionFor("from-b", 10));
    const a = tab({ requestRefresh: requestA, withLock, now: () => now });
    const b = tab({ requestRefresh: requestB, withLock, now: () => now });
    a.channel.peers.push(b.channel);
    b.channel.peers.push(a.channel);

    const [first, second] = await Promise.all([
      a.store.refresh(),
      b.store.refresh(),
    ]);
    expect(first?.access_token).toBe("from-a");
    expect(second?.access_token).toBe("from-a");
    expect(requestB).not.toHaveBeenCalled();
  });

  it("signs out every tab when the server ends the session", async () => {
    const a = tab({
      requestRefresh: vi
        .fn()
        .mockRejectedValue(new ApiError("session_revoked")),
    });
    const b = tab();
    a.channel.peers.push(b.channel);
    a.store.signIn(sessionFor("a", 0));
    b.store.signIn(sessionFor("a", 0));
    const signedOutA = vi.fn();
    const signedOutB = vi.fn();
    a.store.onSignedOut(signedOutA);
    b.store.onSignedOut(signedOutB);

    await expect(a.store.refresh()).resolves.toBeNull();
    expect(a.store.user()).toBeNull();
    expect(b.store.user()).toBeNull();
    expect(signedOutA).toHaveBeenCalledOnce();
    expect(signedOutB).toHaveBeenCalledOnce();
  });

  it("keeps the session and rethrows when the refresh fails for another reason", async () => {
    const { store } = tab({
      requestRefresh: vi.fn().mockRejectedValue(new ApiError("network_error")),
    });
    store.signIn(sessionFor("a", 0));
    await expect(store.refresh()).rejects.toMatchObject({
      code: "network_error",
    });
    expect(store.user()).toEqual(user);
  });

  it("clears the session after sign-out even when the server call fails", async () => {
    const { store } = tab({
      requestLogout: vi.fn().mockRejectedValue(new ApiError("network_error")),
    });
    store.signIn(sessionFor("a", 10));
    await expect(store.signOut()).rejects.toBeInstanceOf(ApiError);
    expect(store.user()).toBeNull();
  });
});
