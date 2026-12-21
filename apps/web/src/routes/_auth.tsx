import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { session } from "../features/auth/session";

/** Every page below this route needs a session. */
export const Route = createFileRoute("/_auth")({
  beforeLoad: ({ location }) => {
    const user = session.user();
    if (!user)
      throw redirect({ to: "/login", search: { next: location.href } });
    return { user };
  },
  component: Outlet,
});
