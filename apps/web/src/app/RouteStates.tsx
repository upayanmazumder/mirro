import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { toApiError } from "../api/errors";
import { useTitle } from "../lib/useTitle";
import { Button } from "../ui/Button";
import { Mo, type MoPose } from "../ui/brand/Mo";
import { Link } from "../ui/Link";

/**
 * The router waits this long before it shows a loading page, so a fast page change never flashes one.
 * Routes with a skeleton of their own wait the same time.
 */
export const PENDING_DELAY_MS = 300;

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

export function PendingPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div role="status" className="flex flex-col items-center gap-2">
        <Mo pose="flap" size={72} />
        <span className="text-muted">Loading</span>
      </div>
    </main>
  );
}

export function ErrorPage({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const queryReset = useQueryErrorResetBoundary();
  const apiError = toApiError(error);
  useTitle("This page did not load");

  useEffect(() => {
    queryReset.reset();
  }, [queryReset]);

  return (
    <StatePage pose="oops" title="This page did not load">
      <p role="alert" className="text-muted">
        {apiError.message}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="primary"
          onPress={() => {
            reset();
            void router.invalidate();
          }}
        >
          Try again
        </Button>
        <Link to="/" className={homeLink}>
          Go home
        </Link>
      </div>
      {apiError.requestId ? (
        <details className="text-muted text-sm">
          <summary className="cursor-default">Details for support</summary>
          <p className="mt-2 font-mono select-all">{apiError.requestId}</p>
        </details>
      ) : null}
    </StatePage>
  );
}

export function NotFoundPage() {
  useTitle("Page not found");
  return (
    <StatePage pose="sleep" title="We can't find this page">
      <Link to="/" className={homeLink}>
        Go home
      </Link>
    </StatePage>
  );
}
