import type { ReactNode } from "react";
import { useTitle } from "../lib/useTitle";

type PageLayoutProps = {
  header: ReactNode;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
};

/** A signed-in page with the app header, a serif title, and the title in the browser tab. */
export function PageLayout({
  header,
  title,
  actions,
  children,
}: PageLayoutProps) {
  useTitle(title);
  return (
    <div className="min-h-dvh">
      {header}
      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-8 sm:px-8 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 tabIndex={-1} className="text-3xl outline-none">
            {title}
          </h1>
          {actions}
        </div>
        {children}
      </main>
    </div>
  );
}
