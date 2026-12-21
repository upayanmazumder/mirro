import { toApiError } from "../../api/errors";
import { logout, refresh, type Session, type User } from "../../api/gen";

const REFRESH_MARGIN_MS = 60_000;
const SIGNED_OUT_CODES = new Set([
  "session_expired",
  "session_revoked",
  "unauthenticated",
]);

export type Message =
  { type: "session"; session: Session } | { type: "signed-out" };

export type SessionDeps = {
  requestRefresh: () => Promise<Session>;
  requestLogout: () => Promise<unknown>;
  withLock: <T>(task: () => Promise<T>) => Promise<T>;
  channel: {
    postMessage: (message: Message) => void;
    addEventListener: (
      type: "message",
      listener: (event: MessageEvent<Message>) => void,
    ) => void;
  } | null;
  now: () => number;
};

export function createSession(deps: SessionDeps) {
  let current: Session | null = null;
  let receivedAt = 0;
  let inFlight: Promise<Session | null> | null = null;
  const listeners = new Set<() => void>();
  const signOutListeners = new Set<() => void>();

  const expiresAt = (session: Session) => Date.parse(session.expires_at);
  const isFresh = (session: Session | null) =>
    session !== null && expiresAt(session) - deps.now() > REFRESH_MARGIN_MS;

  function apply(session: Session | null) {
    current = session;
    receivedAt = deps.now();
    for (const listener of listeners) listener();
  }

  function signedOut(broadcast: boolean) {
    const wasSignedIn = current !== null;
    apply(null);
    if (broadcast)
      deps.channel?.postMessage({ type: "signed-out" } satisfies Message);
    if (wasSignedIn) for (const listener of signOutListeners) listener();
  }

  deps.channel?.addEventListener("message", (event) => {
    const message = event.data;
    if (message.type === "session") apply(message.session);
    else signedOut(false);
  });

  async function runRefresh(): Promise<Session | null> {
    const startedAt = deps.now();
    return deps.withLock(async () => {
      // Another tab may have rotated the cookie while this tab waited for the lock.
      if (receivedAt > startedAt && isFresh(current)) return current;
      try {
        const session = await deps.requestRefresh();
        apply(session);
        deps.channel?.postMessage({
          type: "session",
          session,
        } satisfies Message);
        return session;
      } catch (error) {
        if (SIGNED_OUT_CODES.has(toApiError(error).code)) {
          signedOut(true);
          return null;
        }
        throw error;
      }
    });
  }

  function refreshSession(): Promise<Session | null> {
    inFlight ??= runRefresh().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  return {
    user: (): User | null => current?.user ?? null,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onSignedOut: (listener: () => void) => {
      signOutListeners.add(listener);
      return () => {
        signOutListeners.delete(listener);
      };
    },
    signIn(session: Session) {
      apply(session);
      deps.channel?.postMessage({ type: "session", session } satisfies Message);
    },
    refresh: refreshSession,
    async accessToken(): Promise<string | undefined> {
      if (current === null) return undefined;
      if (isFresh(current)) return current.access_token;
      return (await refreshSession())?.access_token;
    },
    async signOut() {
      try {
        await deps.requestLogout();
      } finally {
        signedOut(true);
      }
    },
  };
}

function browserLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !("locks" in navigator))
    return task();
  return navigator.locks.request("mirro-refresh", task);
}

export const session = createSession({
  requestRefresh: async () => (await refresh({ throwOnError: true })).data,
  requestLogout: () => logout({ throwOnError: true }),
  withLock: browserLock,
  channel:
    typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel("mirro-auth"),
  now: () => Date.now(),
});
