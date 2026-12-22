import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

/**
 * Moves focus to the page heading after each navigation, so screen readers announce the new page.
 * A page that marks a control with data-autofocus gets focus on that control instead.
 */
export function RouteFocus() {
  const router = useRouter();
  useEffect(
    () =>
      router.subscribe("onResolved", ({ fromLocation, toLocation }) => {
        if (!fromLocation || fromLocation.pathname === toLocation.pathname)
          return;
        requestAnimationFrame(() =>
          (
            document.querySelector<HTMLElement>("[data-autofocus]") ??
            document.querySelector<HTMLElement>("main h1, h1")
          )?.focus(),
        );
      }),
    [router],
  );
  return null;
}
