import type { ReactNode } from "react";
import { useTitle } from "../lib/useTitle";
import { Skeleton } from "./Skeleton";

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

type PageSkeletonProps = {
  header: ReactNode;
  /** Tells screen readers what is loading. */
  label: string;
  /** Placeholders shaped like the page's lists. */
  children: ReactNode;
};

/** The page frame while its data loads. The header works at once, and the content keeps its final size. */
export function PageSkeleton({ header, label, children }: PageSkeletonProps) {
  return (
    <div className="min-h-dvh">
      {header}
      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-8 sm:px-8 sm:py-10">
        <p role="status" className="sr-only">
          {label}
        </p>
        <Skeleton className="rounded-control h-10 w-72 max-w-full" />
        {children}
      </main>
    </div>
  );
}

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
            {/* A title beside an icon or a button centers its letters. A title alone keeps its full line box and spacing. */}
            <h1
              tabIndex={-1}
              className={`min-w-0 text-3xl outline-none ${leading || actions ? "heading-centered" : ""}`}
            >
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
