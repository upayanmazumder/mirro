import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { configQuery } from "../../api/client";
import { useTitle } from "../../lib/useTitle";
import { Logo } from "../../ui/brand/Logo";
import { GitHubMark } from "../../ui/brand/GitHubMark";
import { GoogleMark } from "../../ui/brand/GoogleMark";
import { Mo } from "../../ui/brand/Mo";
import { Link } from "../../ui/Link";
import { PaperBoard, StickyNote } from "../../ui/Paper";

type AuthPageProps = {
  /** The browser tab title. */
  title: string;
  heading: string;
  children: ReactNode;
  footer: ReactNode;
};

const providerClass =
  "rounded-control border-line bg-surface text-ink hover:bg-paper inline-flex min-h-10 items-center justify-center gap-2 border px-4 font-bold";

/**
 * Layout for the signed-out pages: the form on the left and a drawing of a board on the right.
 * The drawing hides on narrow screens. GitHub and Google sign-in show only when the server enables them.
 */
export function AuthPage({ title, heading, children, footer }: AuthPageProps) {
  const config = useQuery(configQuery());
  useTitle(title);
  return (
    <div className="grid min-h-dvh min-[900px]:grid-cols-2">
      <main className="mx-auto flex w-full max-w-sm flex-col justify-center gap-6 px-6 py-10">
        <Link to="/welcome" className="rounded-control self-start">
          <Logo size={36} wordmark />
        </Link>
        <h1 tabIndex={-1} className="text-3xl outline-none">
          {heading}
        </h1>
        {children}
        {config.data?.github_enabled || config.data?.google_enabled ? (
          <div className="mt-2 flex flex-col gap-6">
            <div className="text-muted flex items-center gap-3">
              <span aria-hidden="true" className="bg-line h-px flex-1" />
              or
              <span aria-hidden="true" className="bg-line h-px flex-1" />
            </div>
            <div className="flex flex-col gap-3">
              {config.data.github_enabled ? (
                <a
                  href={`${config.data.api_url}/api/auth/github/start`}
                  className={providerClass}
                >
                  <GitHubMark />
                  Continue with GitHub
                </a>
              ) : null}
              {config.data.google_enabled ? (
                <a
                  href={`${config.data.api_url}/api/auth/google/start`}
                  className={providerClass}
                >
                  <GoogleMark />
                  Continue with Google
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
        <p className="text-sm">{footer}</p>
        {/* A new tab keeps the half-filled form in this one. */}
        <Link
          to="/privacy"
          target="_blank"
          rel="noopener"
          className="text-muted rounded-control self-start text-sm underline underline-offset-4"
        >
          Privacy policy <span className="sr-only">(opens in a new tab)</span>
        </Link>
      </main>
      <PaperBoard className="border-line hidden border-l min-[900px]:block">
        <div
          aria-hidden="true"
          className="absolute inset-0 grid place-items-center"
        >
          <div className="relative h-96 w-[30rem]">
            <StickyNote className="top-2 left-0 h-36 w-44 -rotate-3 text-xl">
              Ideas for the launch
            </StickyNote>
            <StickyNote
              fill="mint"
              className="top-0 right-2 h-36 w-44 rotate-2 text-xl"
            >
              Ask Eddie about pricing
            </StickyNote>
            <StickyNote
              fill="sky"
              className="bottom-4 left-10 h-36 w-44 rotate-1 text-xl"
            >
              Draw the sign-up flow
            </StickyNote>
            <span className="absolute right-0 bottom-0">
              <Mo pose="idle" size={200} />
            </span>
          </div>
        </div>
      </PaperBoard>
    </div>
  );
}
