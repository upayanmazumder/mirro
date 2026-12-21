import { createFileRoute, redirect } from "@tanstack/react-router";
import { nextSearch } from "../features/auth/next";
import { session } from "../features/auth/session";

/** GitHub sign-in sets the refresh cookie and returns here. A refresh turns that cookie into a session. */
export const Route = createFileRoute("/auth/callback")({
  validateSearch: nextSearch,
  beforeLoad: async ({ search }) => {
    const restored = await session.refresh();
    if (restored) throw redirect({ href: search.next, replace: true });
    throw redirect({
      to: "/login",
      search: { next: search.next },
      replace: true,
    });
  },
});
