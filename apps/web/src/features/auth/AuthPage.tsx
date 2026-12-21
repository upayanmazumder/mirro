import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { configQuery } from "../../api/client";
import { useTitle } from "../../lib/useTitle";
import { Logo } from "../../ui/brand/Logo";

type AuthPageProps = {
  title: string;
  children: ReactNode;
  footer: ReactNode;
};

/** Layout for the signed-out pages. GitHub sign-in shows only when the server enables it. */
export function AuthPage({ title, children, footer }: AuthPageProps) {
  const config = useQuery(configQuery());
  useTitle(title);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <Logo size={36} wordmark />
      <h1 tabIndex={-1} className="text-3xl outline-none">
        {title}
      </h1>
      {children}
      {config.data?.github_enabled ? (
        <a
          href={`${config.data.api_url}/api/auth/github/start`}
          className="rounded-control border-line bg-surface text-ink hover:bg-paper inline-flex min-h-10 items-center justify-center border px-4 font-bold"
        >
          Continue with GitHub
        </a>
      ) : null}
      <p>{footer}</p>
    </main>
  );
}
