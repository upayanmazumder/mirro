import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { apiAnswers } from "../api/client";
import { toApiError, type ApiError } from "../api/errors";
import { session } from "../features/auth/session";
import { useTitle } from "../lib/useTitle";
import { Button } from "../ui/Button";
import { Mo, type MoPose } from "../ui/brand/Mo";
import { Link } from "../ui/Link";

/**
 * The router waits this long before it shows a loading page, so a fast page change never flashes one.
 * Routes with a skeleton of their own wait the same time.
 */
export const PENDING_DELAY_MS = 300;
/** Once the loading page shows, it stays at least this long, so it never flickers. */
export const PENDING_MIN_MS = 500;
/** A page that is still loading after this long is likely waiting on a server that does not answer. */
export const UNREACHABLE_AFTER_MS = 8_000;
/** A page that failed because the server was out of reach asks again this often. */
export const RETRY_EVERY_MS = 5_000;

const homeLink =
  "rounded-control border-line bg-surface text-ink hovered:bg-paper focus-visible:ring-accent inline-flex min-h-10 items-center border px-4 font-bold outline-none focus-visible:ring-2";

function StatePage({
  pose,
  title,
  children,
}: {
  pose: MoPose;
  title: string;
  children?: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <Mo pose={pose} size={120} />
      <h1 tabIndex={-1} className="text-3xl outline-none">
        {title}
      </h1>
      {children}
    </main>
  );
}

/** The title, line, and button for a server that does not answer. The page keeps asking by itself. */
function UnreachableState({
  retry,
  auto,
}: {
  retry: () => void;
  auto: boolean;
}) {
  useTitle("Server not reachable");
  const ask = useEffectEvent(retry);
  useEffect(() => {
    if (!auto) return;
    let gone = false;
    // Loading the page again shows the loading page first, so the timer asks the API a small question and reloads only when it answers.
    const timer = setInterval(() => {
      void apiAnswers().then((answers) => {
        if (answers && !gone) ask();
      });
    }, RETRY_EVERY_MS);
    // The network coming back is the best moment to ask, so the page does not wait for the timer.
    window.addEventListener("online", ask);
    return () => {
      gone = true;
      clearInterval(timer);
      window.removeEventListener("online", ask);
    };
  }, [auto]);
  return (
    <StatePage pose="oops" title="Mirro can't reach the server">
      <p role="alert" className="text-muted">
        Check your connection. Mirro keeps trying.
      </p>
      <Button variant="primary" onPress={retry}>
        Try again
      </Button>
    </StatePage>
  );
}

/**
 * The one page for a navigation on its way somewhere else: Mo flaps and flies in place.
 * index.html draws the same Mo without JS, so the first paint matches it.
 * The word stays for screen readers only.
 */
export function TransitionPage() {
  return (
    <main className="mo-transition">
      <div role="status" className="mo-transition-status">
        <span className="mo-flight">
          <Mo pose="fly" size={120} />
        </span>
        <span className="sr-only">Loading</span>
      </div>
    </main>
  );
}

export function PendingPage() {
  const router = useRouter();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), UNREACHABLE_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  // The page is still loading underneath, so it replaces this one as soon as the server answers.
  if (slow)
    return (
      <UnreachableState auto={false} retry={() => void router.invalidate()} />
    );
  return <TransitionPage />;
}

/** Codes that mean the request never got an answer from the API. */
const unreachable: Partial<Record<ApiError["code"], true>> = {
  network_error: true,
  request_timeout: true,
  service_unavailable: true,
};

/** Codes that mean the session ended. They lead to the sign-in page, never to an error page. */
const sessionEnded: Partial<Record<ApiError["code"], true>> = {
  unauthenticated: true,
  session_expired: true,
  session_revoked: true,
  token_expired: true,
};

/** What a missing thing is called in the not-found title, by the code the API sends. */
const missing: Partial<Record<ApiError["code"], string>> = {
  board_not_found: "board",
  workspace_not_found: "workspace",
  not_found: "page",
};

function NotFoundState({ what }: { what: string }) {
  useTitle(`${what[0]?.toUpperCase()}${what.slice(1)} not found`);
  return (
    <StatePage pose="sleep" title={`We can't find this ${what}`}>
      <Link to="/" className={homeLink}>
        Go home
      </Link>
    </StatePage>
  );
}

export function ErrorPage({ error, reset }: ErrorComponentProps) {
  const apiError = toApiError(error);
  const what = missing[apiError.code];
  // A retry cannot bring back a board or workspace that is gone, so it gets its own page.
  if (what !== undefined) return <NotFoundState what={what} />;
  if (sessionEnded[apiError.code])
    return <SessionRedirect error={apiError} cause={error} reset={reset} />;
  if (unreachable[apiError.code]) return <UnreachablePage reset={reset} />;
  if (isStaleCode(error) && canReloadForCode()) return <StaleReload />;
  return <FailedState error={apiError} cause={error} reset={reset} />;
}

/** Clears the failed queries, and asks the router to load the page again. */
function useReload(reset: () => void): () => void {
  const router = useRouter();
  const queryReset = useQueryErrorResetBoundary();
  return () => {
    queryReset.reset();
    reset();
    void router.invalidate();
  };
}

/** A session refresh this soon after one that did not help means the server keeps refusing it. */
const SESSION_RETRY_GAP_MS = 10_000;
let sessionRetriedAt = 0;

/**
 * Sends a page whose session ended to the sign-in page, which comes back here after sign-in.
 * A session that refreshes still works, so the page loads again once instead.
 */
function SessionRedirect({
  error,
  cause,
  reset,
}: {
  error: ApiError;
  cause: unknown;
  reset: () => void;
}) {
  const router = useRouter();
  const reload = useEffectEvent(useReload(reset));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    const toSignIn = () =>
      void router.navigate({
        to: "/login",
        search: { next: router.state.location.href },
        replace: true,
      });
    if (session.user() === null) {
      toSignIn();
      return;
    }
    void session
      .refresh()
      .catch(() => null)
      .then((restored) => {
        if (gone) return;
        if (restored === null) {
          toSignIn();
          return;
        }
        // The sign-in page sends a signed-in person back, so a session the server keeps refusing gets the error page.
        if (Date.now() - sessionRetriedAt < SESSION_RETRY_GAP_MS) {
          setFailed(true);
          return;
        }
        sessionRetriedAt = Date.now();
        reload();
      });
    return () => {
      gone = true;
    };
  }, [router]);
  if (failed) return <FailedState error={error} cause={cause} reset={reset} />;
  return <TransitionPage />;
}

/** Shows the transition while one reload fetches the new code files. */
function StaleReload() {
  useEffect(() => {
    reloadOnce();
  }, []);
  return <TransitionPage />;
}

function UnreachablePage({ reset }: { reset: () => void }) {
  return <UnreachableState auto retry={useReload(reset)} />;
}

function FailedState({
  error: apiError,
  cause,
  reset,
}: {
  error: ApiError;
  cause: unknown;
  reset: () => void;
}) {
  const reload = useReload(reset);
  const queryReset = useQueryErrorResetBoundary();
  useTitle("This page did not load");

  useEffect(() => {
    queryReset.reset();
  }, [queryReset]);

  // A crash in the browser has no request id. The console keeps its stack for whoever debugs it.
  useEffect(() => {
    if (apiError.requestId === null) console.error(cause);
  }, [apiError.requestId, cause]);

  const detail =
    apiError.requestId ??
    (cause instanceof Error ? `${cause.name}: ${cause.message}` : undefined);

  return (
    <StatePage pose="oops" title="This page did not load">
      <p role="alert" className="text-muted">
        {apiError.message}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="primary" onPress={reload}>
          Try again
        </Button>
        <Link to="/" className={homeLink}>
          Go home
        </Link>
      </div>
      {detail ? (
        <details className="text-muted text-sm">
          <summary>Details for support</summary>
          <p className="mt-2 font-mono break-all select-all">{detail}</p>
        </details>
      ) : null}
    </StatePage>
  );
}

/** The messages Chromium, Firefox, and Safari give when a lazy code file fails to load. */
const STALE_CODE =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/;
const RELOADED_AT = "mirro.reloaded-for-code";
/** A second failure this soon after a reload means the file is really missing, so the page stays. */
const RELOAD_GAP_MS = 30_000;

function isStaleCode(cause: unknown): boolean {
  return cause instanceof Error && STALE_CODE.test(cause.message);
}

function reloadedRecently(): boolean {
  return (
    Date.now() - Number(sessionStorage.getItem(RELOADED_AT) ?? 0) <
    RELOAD_GAP_MS
  );
}

/** After a deploy an old page can ask for a code file that is gone. One reload loads the new files. */
function canReloadForCode(): boolean {
  try {
    return !reloadedRecently();
  } catch {
    // Without storage a reload could repeat, so the error page stays instead.
    return false;
  }
}

function reloadOnce(): void {
  try {
    if (reloadedRecently()) return;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  } catch {
    return;
  }
  window.location.reload();
}

export function NotFoundPage() {
  return <NotFoundState what="page" />;
}
