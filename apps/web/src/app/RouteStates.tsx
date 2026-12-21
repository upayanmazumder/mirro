import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import { type ErrorComponentProps, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { toApiError } from "../api/errors";
import { useTitle } from "../lib/useTitle";
import { Button } from "../ui/Button";
import { Link } from "../ui/Link";

function StatePage({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <h1 tabIndex={-1} className="text-2xl outline-none">
        {title}
      </h1>
      {children}
    </main>
  );
}

export function PendingPage() {
  return (
    <StatePage title="Loading">
      <p role="status">Mirro is loading this page.</p>
    </StatePage>
  );
}

export function ErrorPage({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const queryReset = useQueryErrorResetBoundary();
  const apiError = toApiError(error);
  useTitle("Mirro cannot show this page");

  useEffect(() => {
    queryReset.reset();
  }, [queryReset]);

  return (
    <StatePage title="Mirro cannot show this page">
      <p role="alert">{apiError.message}</p>
      {apiError.requestId ? (
        <p className="text-muted text-sm">Request ID: {apiError.requestId}</p>
      ) : null}
      <div className="flex gap-2">
        <Button
          variant="primary"
          onPress={() => {
            reset();
            void router.invalidate();
          }}
        >
          Try again
        </Button>
        <Link
          to="/"
          className="rounded-control text-accent inline-flex min-h-10 items-center px-3 font-bold underline"
        >
          Go to your workspaces
        </Link>
      </div>
    </StatePage>
  );
}

export function NotFoundPage() {
  useTitle("Page not found");
  return (
    <StatePage title="Page not found">
      <p>Mirro cannot find this page.</p>
      <Link to="/">Go to your workspaces</Link>
    </StatePage>
  );
}
