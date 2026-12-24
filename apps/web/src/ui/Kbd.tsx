import type { ReactNode } from "react";

/** One key or key combination, such as S or Ctrl K. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="border-line bg-raised text-muted touch:hidden inline-grid h-5 min-w-5 place-items-center rounded-[5px] border px-1 font-sans text-xs leading-none shadow-[inset_0_-1px_0_var(--color-line)]">
      {children}
    </kbd>
  );
}
