import type { ReactNode } from "react";

type PageLayoutProps = {
  header: ReactNode;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
};

export function PageLayout({
  header,
  title,
  actions,
  children,
}: PageLayoutProps) {
  return (
    <div className="min-h-dvh">
      {header}
      <main className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 tabIndex={-1} className="text-3xl font-bold outline-none">
            {title}
          </h1>
          {actions}
        </div>
        {children}
      </main>
    </div>
  );
}
