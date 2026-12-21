import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { getConfigOptions } from "../../api/gen/@tanstack/react-query.gen";
import { Link } from "../../ui/Link";

type AuthPageProps = {
  title: string;
  children: ReactNode;
  footer: ReactNode;
};

/** Layout for the signed-out pages. GitHub sign-in shows only when the server enables it. */
export function AuthPage({ title, children, footer }: AuthPageProps) {
  const config = useQuery({ ...getConfigOptions(), staleTime: Infinity });
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <p className="text-xl font-bold">Mirro</p>
      <h1 tabIndex={-1} className="text-3xl font-bold outline-none">
        {title}
      </h1>
      {children}
      {config.data?.github_enabled ? (
        <a
          href="/api/auth/github/start"
          className="inline-flex min-h-9 items-center justify-center rounded-control border border-grid bg-rail px-3 font-bold"
        >
          Continue with GitHub
        </a>
      ) : null}
      <p>{footer}</p>
    </main>
  );
}

export { Link as AuthLink };
