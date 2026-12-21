import { useEffect } from "react";

/** Sets the browser tab title to "<page> · Mirro", or "Mirro" without a page. */
export function useTitle(page?: string): void {
  useEffect(() => {
    document.title = page ? `${page} · Mirro` : "Mirro";
  }, [page]);
}
