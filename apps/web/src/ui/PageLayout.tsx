import type { ReactNode } from "react";
import { useTitle } from "../lib/useTitle";

type PageLayoutProps = {
  header: ReactNode;
  title: string;
  /** The browser tab title when it differs from the page heading, such as "Home" for a greeting. */
  documentTitle?: string;
  /** A picture before the heading, such as the workspace icon. */
  leading?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
};

/** A signed-in page with the app header, a serif title, and the title in the browser tab. */
export function PageLayout({
  header,
  title,
  documentTitle = title,
  leading,
  actions,
  children,
}: PageLayoutProps) {
  useTitle(documentTitle);
  return (
    <div className="min-h-dvh">
      {header}
      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-8 sm:px-8 sm:py-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            {leading}
            <h1 tabIndex={-1} className="min-w-0 text-3xl outline-none">
              {title}
            </h1>
          </div>
          {actions}
        </div>
        {children}
      </main>
    </div>
  );
}
